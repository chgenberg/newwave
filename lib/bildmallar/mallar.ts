import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { readAsset } from "@/lib/newwave/asset";
import { arEgetMarke } from "@/lib/register/profil";
import { CLUBS_DIR, clubVector } from "@/lib/newwave/clubRegistry";
import { wordmarkUrlNu } from "@/lib/newwave/wordmark/spec";
import { nwgFoto } from "@/lib/nwg/foto";
import { sortiment } from "@/lib/nwg/sortiment";
import type { Ruta } from "@/lib/nwg/types";
import { pocClub, readSpec, scarfYta } from "@/lib/poc/build";
import { newId, query } from "@/lib/poc/db";
import { METODER, type Pt, rendera, type Yta } from "./motor";

/**
 * Bildmallarna (krav 16): fotot och ytorna i databasen, kontrollen av ytorna, importen ur New Waves egna produktfoton
 * (med deras inritade ytor: den rekommenderade blir mallens yta, "ej tryck" blir masker, gränsen blir klippytan) och
 * mallen ritad för en klubb, med det som saknas eller bör ses över som undantag (krav 16.8).
 */

export const TYPER = ["studio", "galge", "person", "vikt", "grupp", "lifestyle", "detalj"] as const;
export type MallTyp = (typeof TYPER)[number];
export const TYP_NAMN: Record<MallTyp, string> = { studio: "Studio", galge: "På galge", person: "På person", vikt: "Vikt", grupp: "Grupp", lifestyle: "Lifestyle", detalj: "Detalj" };
export const isMallTyp = (v: unknown): v is MallTyp => TYPER.includes(v as MallTyp);
/** Produkten syns hel i formaten (aldrig beskuren) för de här typerna; person och lifestyle fyller formatet. */
export const helTyp = (t: MallTyp) => t !== "person" && t !== "lifestyle";

const P = z.tuple([z.number().min(-0.5).max(1.5), z.number().min(-0.5).max(1.5)]);
export const YtaSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  etikett: z.string().trim().min(1).max(60),
  yta: z.union([
    z.object({ quad: z.tuple([P, P, P, P]), fill: z.number().min(0.1).max(1.5).optional(), aspect: z.number().min(0.05).max(20).optional() }),
    z.object({
      cx: z.number(),
      cy: z.number(),
      w: z.number().min(0.005).max(2),
      h: z.number().min(0.005).max(2),
      rx: z.number().min(-80).max(80).optional(),
      ry: z.number().min(-80).max(80).optional(),
      rz: z.number().min(-180).max(180).optional(),
      bend: z.number().min(0).max(270).optional(),
      top: z.boolean().optional(),
      round: z.object({ r: z.number().min(0.01).max(2), e: z.number().min(-60).max(60) }).optional(),
    }),
  ]),
  mask: z.array(z.array(P).min(3).max(200)).max(20).optional(),
  klipp: z.array(P).min(3).max(200).optional(),
  metod: z.enum(METODER),
  mork: z.boolean(),
  mjuk: z.boolean(),
  motiv: z.enum(["wordmark", "marke"]),
  egen: z.object({ bas: z.string().regex(/^egen-[a-z0-9]+\.\d+$/), yta: z.string().regex(/^yta-[a-j]$/), farg: z.string().regex(/^#[0-9A-F]{6}$/) }).optional(),
});
export const YtorSchema = z.array(YtaSchema).min(1).max(12);

/** Högst så här stort uppladdat foto: proxyn (proxy.ts) buffrar 10 MB av varje anrop. */
export const MAX_FOTO = 9_500_000;

/** Den första ytan i en ny mall: en plan yta mitt på fotot, som man sedan flyttar. */
export const ytaMitt = (): Yta => ({ id: "yta-1", etikett: "Yta 1", yta: { quad: [[0.38, 0.32], [0.62, 0.32], [0.62, 0.5], [0.38, 0.5]] }, metod: "tryck", mork: false, mjuk: true, motiv: "wordmark" });

export type Mall = { id: string; companyId: string; namn: string; typ: MallTyp; bredd: number; hojd: number; ytor: Yta[]; kalla?: string; status: "utkast" | "godkand"; updatedAt: string };

const till = (r: Record<string, unknown>): Mall => ({
  id: String(r.id),
  companyId: String(r.company_id),
  namn: String(r.namn),
  typ: r.typ as MallTyp,
  bredd: Number(r.bredd),
  hojd: Number(r.hojd),
  ytor: (r.ytor as Yta[]) ?? [],
  ...(r.kalla ? { kalla: String(r.kalla) } : {}),
  status: r.status as Mall["status"],
  updatedAt: new Date(r.updated_at as string).toISOString(),
});
const KOL = "id, company_id, namn, typ, bredd, hojd, ytor, kalla, status, updated_at";

export async function listaMallar(companyId: string): Promise<Mall[]> {
  return (await query(`SELECT ${KOL} FROM image_templates WHERE company_id = $1 ORDER BY updated_at DESC`, [companyId])).map(till);
}

export async function hamtaMall(id: string, companyId: string): Promise<Mall | null> {
  const [r] = await query(`SELECT ${KOL} FROM image_templates WHERE id = $1 AND company_id = $2`, [id, companyId]);
  return r ? till(r) : null;
}

export async function mallFoto(id: string, companyId: string): Promise<{ data: Buffer; typ: string } | null> {
  const [r] = await query<{ foto: Buffer; foto_typ: string }>("SELECT foto, foto_typ FROM image_templates WHERE id = $1 AND company_id = $2", [id, companyId]);
  return r ? { data: r.foto, typ: r.foto_typ } : null;
}

/** Ett nytt foto: JPEG eller PNG upp till 25 MB och högst 8 000 px. */
async function las(foto: Buffer): Promise<{ data: Buffer; typ: string; bredd: number; hojd: number }> {
  const m = await sharp(foto).metadata().catch(() => null);
  if (!m?.width || !m.height || !["jpeg", "png", "webp"].includes(m.format ?? "")) throw new Error("Fotot ska vara JPEG, PNG eller WEBP.");
  if (foto.length > 25_000_000 || Math.max(m.width, m.height) > 8000) throw new Error("Fotot är för stort (högst 25 MB och 8 000 px).");
  // Webbens färgrymd och rätt håll, en gång när fotot läggs in.
  const data = await sharp(foto).rotate().toColourspace("srgb").jpeg({ quality: 94 }).toBuffer();
  const ny = await sharp(data).metadata();
  return { data, typ: "image/jpeg", bredd: ny.width!, hojd: ny.height! };
}

export async function nyMall(m: { companyId: string; namn: string; typ: MallTyp; foto: Buffer; ytor: Yta[]; kalla?: string }, anvandare: string): Promise<Mall> {
  const ytor = YtorSchema.parse(m.ytor);
  const f = await las(m.foto);
  const [r] = await query(
    `INSERT INTO image_templates (id, company_id, namn, typ, foto, foto_typ, bredd, hojd, ytor, kalla, skapad_av) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING ${KOL}`,
    [newId("bm"), m.companyId, m.namn.trim().slice(0, 80), m.typ, f.data, f.typ, f.bredd, f.hojd, JSON.stringify(ytor), m.kalla ?? null, anvandare],
  );
  return till(r);
}

/** Ändrar namn, typ, ytor eller läge. En godkänd mall som ändras blir ett utkast igen. */
export async function sparaMall(id: string, companyId: string, a: Partial<{ namn: string; typ: MallTyp; ytor: Yta[]; status: Mall["status"] }>): Promise<Mall | null> {
  const ytor = a.ytor ? YtorSchema.parse(a.ytor) : undefined;
  const status = a.status ?? (a.ytor || a.typ ? "utkast" : undefined);
  const [r] = await query(
    `UPDATE image_templates SET namn = coalesce($3, namn), typ = coalesce($4, typ), ytor = coalesce($5::jsonb, ytor), status = coalesce($6, status), updated_at = now()
     WHERE id = $1 AND company_id = $2 RETURNING ${KOL}`,
    [id, companyId, a.namn?.trim().slice(0, 80) || null, a.typ ?? null, ytor ? JSON.stringify(ytor) : null, status ?? null],
  );
  return r ? till(r) : null;
}

export async function taBortMall(id: string, companyId: string): Promise<boolean> {
  return (await query("DELETE FROM image_templates WHERE id = $1 AND company_id = $2 RETURNING id", [id, companyId])).length > 0;
}

const horn = (r: Ruta): [Pt, Pt, Pt, Pt] => [
  [r.x, r.y],
  [r.x + r.w, r.y],
  [r.x + r.w, r.y + r.h],
  [r.x, r.y + r.h],
];
const lum = (hex: string) => {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
};

/**
 * Mallar ur New Waves egna produktfoton (framifrån), en per plagg och färg som har en rekommenderad yta: ytan blir
 * mallens bröstyta, "ej tryck" blir masker och gränsen klippytan. Redan importerade foton hoppas över.
 */
export async function importeraNwg(companyId: string, anvandare: string, opts: { max?: number } = {}): Promise<{ nya: number; hoppade: number }> {
  const s = sortiment();
  if (!s) return { nya: 0, hoppade: 0 };
  const finns = new Set((await query<{ kalla: string }>("SELECT kalla FROM image_templates WHERE company_id = $1 AND kalla IS NOT NULL", [companyId])).map((r) => r.kalla));
  let [nya, hoppade] = [0, 0];
  for (const plagg of s.plagg) {
    for (const farg of plagg.farger) {
      if (nya >= (opts.max ?? 400)) return { nya, hoppade };
      const bild = farg.bilder.fram;
      const kalla = `nwg:${plagg.nr}:${farg.kod}:fram`;
      if (!bild?.yta || finns.has(kalla)) {
        hoppade++;
        continue;
      }
      const foto = await nwgFoto(plagg.nr, farg.kod, "fram").catch(() => null);
      if (!foto) {
        hoppade++;
        continue;
      }
      const grans = bild.ytor?.find((y) => y.typ === "grans");
      const yta: Yta = {
        id: "brost",
        etikett: "Bröstet",
        yta: { quad: horn(bild.yta) },
        ...(bild.ytor?.some((y) => y.typ === "ejtryck") ? { mask: bild.ytor.filter((y) => y.typ === "ejtryck").map(horn) } : {}),
        ...(grans ? { klipp: horn(grans) } : {}),
        metod: "tryck",
        mork: lum(farg.hex) < 110,
        mjuk: true,
        motiv: "wordmark",
      };
      await nyMall({ companyId, namn: `${plagg.namn} · ${farg.namn}`, typ: "studio", foto, ytor: [yta], kalla }, anvandare);
      nya++;
    }
  }
  return { nya, hoppade };
}

// ── En klubbs bild ──────────────────────────────────────────────────────────

/** Vad som läggs på ytorna: ett av klubbens wordmarks, eller klubbens märke. */
export type Design = { wordmark?: string };

async function marke(clubId: string, logo: string): Promise<Buffer | null> {
  if (arEgetMarke(logo)) return readAsset(logo);
  for (const dir of ["logos-hd", "logos"]) {
    const f = await readFile(path.join(CLUBS_DIR, dir, `${clubId}.png`)).catch(() => null);
    if (f) return f;
  }
  return logo ? readAsset(logo) : null;
}

/** Klubbens senast godkända eller publicerade halsduk i bolaget, som den stickas (för en stickad yta). */
async function halsduk(clubId: string, companyId: string): Promise<Buffer | null> {
  const [r] = await query<{ spec: Record<string, unknown> }>(
    "SELECT spec FROM club_products WHERE club_id = $1 AND kind = 'halsduk' AND status IN ('godkand', 'publicerad') AND design_id IN (SELECT id FROM designs WHERE company_id = $2) ORDER BY updated_at DESC LIMIT 1",
    [clubId, companyId],
  );
  const spec = r ? readSpec(r.spec) : null;
  return spec?.kind === "halsduk" ? scarfYta(spec, 2400).catch(() => null) : null;
}

/** Mallen ritad för klubben: bilden (PNG i fotots format), och det som saknas eller bör ses över. */
export async function renderaForKlubb(mall: Mall, foto: Buffer, clubId: string, design: Design): Promise<{ png: Buffer | null; undantag: string[]; clubName: string }> {
  const club = await pocClub(clubId);
  if (!club) return { png: null, undantag: ["Klubben finns inte i registret."], clubName: clubId };
  const undantag: string[] = [];
  const motiv: Record<string, Buffer | null> = {};
  const vektor = await clubVector(clubId).catch(() => undefined);
  for (const y of mall.ytor) {
    // En yta på bolagets egen produkt (lib/egna) får motivet som det tillverkas.
    const eget = y.egen ? await (await import("@/lib/egna/bildmallar")).egetMotiv(mall, y, clubId, design.wordmark).catch(() => null) : null;
    if (eget) {
      motiv[y.id] = eget.png;
      if (eget.stopp) undantag.push(eget.stopp);
    } else if (y.metod === "stick") {
      motiv[y.id] = await halsduk(clubId, mall.companyId);
      if (!motiv[y.id]) undantag.push("Klubben har ingen godkänd halsduk.");
    } else if (y.motiv === "marke") {
      motiv[y.id] = await marke(clubId, club.logo);
      if (!motiv[y.id]) undantag.push("Klubbens märke saknas.");
      else if (vektor?.k !== "godkand" && !arEgetMarke(club.logo)) undantag.push("Märket är inte omritat som vektor och kan bli otydligt i stora format.");
    } else {
      if (!design.wordmark) {
        undantag.push("Ingen design är vald för wordmarket.");
        continue;
      }
      motiv[y.id] = await readAsset(wordmarkUrlNu({ template: design.wordmark, icon: true, ornament: true }, clubId, y.mork ? "dark" : "light", 2400)).catch(() => null);
      if (!motiv[y.id]) undantag.push("Wordmarket gick inte att rita för klubben.");
    }
  }
  if (!Object.values(motiv).some(Boolean)) return { png: null, undantag, clubName: club.name };
  const r = await rendera(foto, mall.ytor, motiv);
  return { png: r.png, undantag: [...new Set(undantag)], clubName: club.name };
}
