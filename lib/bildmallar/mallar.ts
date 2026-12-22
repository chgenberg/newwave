import sharp from "sharp";
import { z } from "zod";
import { DelarSchema } from "@/lib/delar/regler";
import { VisaFel } from "@/lib/fel";
import { readAsset } from "@/lib/newwave/asset";
import { arEgetMarke } from "@/lib/register/profil";
import { arTypsnittRef } from "@/lib/register/typsnitt";
import { clubVector } from "@/lib/newwave/clubRegistry";
import { wordmarkUrlNu } from "@/lib/newwave/wordmark/spec";
import { bolagetsMall } from "@/lib/newwave/wordmark/store";
import { iBild, nwgData } from "@/lib/nwg/bas";
import { lokaltNwgFoto, nwgFoto } from "@/lib/nwg/foto";
import { sortiment } from "@/lib/nwg/sortiment";
import { type NwgBild, type Ruta, VINKLAR, type Vinkel } from "@/lib/nwg/types";
import { pocClub, readSpec, scarfYta } from "@/lib/poc/build";
import { type Db, newId, query, tx } from "@/lib/poc/db";
import { getDesign } from "@/lib/poc/store";
import { designPa, frittMarke, komponera, marke, stadadPlaggfarg, stickad, synsMot, taligtForMultiply, type Underlag, underlagFor, wordmarkPa } from "./motiv";
import { DEL_SLAG, isDelFarg, MAX_DELAR, type MotivDel } from "./motivdel";
import { METODER, type Pt, rendera, type Yta, ytansKvot } from "./motor";
import type { Uppstallningen } from "./uppstallning";
import { forLitenNarbild } from "./val";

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

const andel = z.number().min(0).max(1);
const DelSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,20}$/),
    slag: z.enum(DEL_SLAG),
    x: andel,
    y: andel,
    w: z.number().min(0.01).max(1),
    h: z.number().min(0.01).max(1),
    rot: z.number().min(-180).max(180).optional(),
    farg: z.custom<MotivDel["farg"]>((v) => v === undefined || isDelFarg(v)).optional(),
    mall: z.string().regex(/^[a-z0-9-]{2,60}$/).optional(),
    andring: DelarSchema.pick({ stor: true }).optional(),
    design: z.string().regex(/^ds-[a-z0-9]{1,30}$/).optional(),
    utanMarke: z.boolean().optional(),
    grafik: z.string().regex(/^bg-[a-f0-9]{12}$/).optional(),
    text: z.string().max(300).optional(),
    typsnitt: z.custom<string>((v) => v === undefined || v === "klubb" || arTypsnittRef(v)).optional(),
    versal: z.boolean().optional(),
    sparr: z.number().min(-0.1).max(1).optional(),
    rad: z.number().min(0.5).max(3).optional(),
    bryt: z.boolean().optional(),
    just: z.enum(["vanster", "mitt", "hoger"]).optional(),
    bage: z.number().min(-200).max(200).optional(),
    storlek: z.number().min(0.01).max(1).optional(),
  })
  // Rutan ligger alltid inom ytan; avrundningen får vara en tusendel.
  .refine((d) => d.x + d.w <= 1.001 && d.y + d.h <= 1.001, "Delen går utanför ytan.");

/** Andelar av fotot. En detaljbild visar en del av en yta, så hörnen kan ligga långt utanför. */
const P = z.tuple([z.number().min(-6).max(7), z.number().min(-6).max(7)]);
export const YtaSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  etikett: z.string().trim().min(1).max(60),
  yta: z.union([
    z.object({ quad: z.tuple([P, P, P, P]), fill: z.number().min(0.1).max(1.5).optional(), aspect: z.number().min(0.05).max(20).optional() }),
    z.object({
      cx: z.number(),
      cy: z.number(),
      w: z.number().min(0.005).max(12),
      h: z.number().min(0.005).max(12),
      rx: z.number().min(-80).max(80).optional(),
      ry: z.number().min(-80).max(80).optional(),
      rz: z.number().min(-180).max(180).optional(),
      bend: z.number().min(0).max(270).optional(),
      top: z.boolean().optional(),
      round: z.object({ r: z.number().min(0.01).max(12), e: z.number().min(-60).max(60) }).optional(),
      avstand: z.number().min(0.5).max(60).optional(),
    }),
  ]),
  mask: z.array(z.array(P).min(3).max(200)).max(20).optional(),
  klipp: z.array(P).min(3).max(200).optional(),
  metod: z.enum(METODER),
  mork: z.boolean(),
  mjuk: z.boolean(),
  motiv: z.enum(["wordmark", "marke"]),
  egen: z.object({ bas: z.string().regex(/^egen-[a-z0-9]+\.\d+$/), yta: z.string().regex(/^yta-[a-j]$/), farg: z.string().regex(/^#[0-9A-F]{6}$/) }).optional(),
  fritt: z.boolean().optional(),
  delar: z.array(DelSchema).min(1).max(MAX_DELAR).optional(),
  plagg: z.string().regex(/^#[0-9A-F]{6}$/).optional(),
  cm: z.number().min(0.5).max(500).optional(),
  lager: z.object({ nr: z.number().int().min(0).max(20), x: z.number().min(-3).max(3), y: z.number().min(-3).max(3), s: z.number().min(0.01).max(6) }).optional(),
});
/** Åtta produkter i en grupp med upp till sex ytor var. */
export const MAX_YTOR = 48;
export const YtorSchema = z.array(YtaSchema).min(1).max(MAX_YTOR);

/** Högst så här stort uppladdat foto: proxyn (proxy.ts) buffrar 10 MB av varje anrop. */
export const MAX_FOTO = 9_500_000;

/** Den första ytan i en ny mall: en plan yta mitt på fotot, som man sedan flyttar. */
export const ytaMitt = (): Yta => ({ id: "yta-1", etikett: "Yta 1", yta: { quad: [[0.38, 0.32], [0.62, 0.32], [0.62, 0.5], [0.38, 0.5]] }, metod: "tryck", mork: false, mjuk: true, motiv: "wordmark", fritt: true });

/** Rätten till ett eget foto (krav 16.3): fotografen, var bilden kommer ifrån och sista dagen den får användas. */
export type Ratt = { fotograf?: string; kalla?: string; till?: string };
export type Mall = {
  id: string;
  companyId: string;
  namn: string;
  typ: MallTyp;
  bredd: number;
  hojd: number;
  ytor: Yta[];
  kalla?: string;
  status: "utkast" | "godkand";
  updatedAt: string;
  ratt?: Ratt;
  /** Uppställningen i en gruppbild (./grupp.ts). */
  grupp?: Uppstallningen;
};

/** Dagens datum i Sverige, som ÅÅÅÅ-MM-DD. */
export const idag = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
/** Rätten till fotot har gått ut: det går inte att använda för nya bilder. Sista dagen gäller hela dagen. */
export const utgangen = (m: Pick<Mall, "ratt">) => Boolean(m.ratt?.till && m.ratt.till < idag());
export const UTGANGEN = "Rätten att använda fotot har gått ut.";

const till = (r: Record<string, unknown>): Mall => ({
  id: String(r.id),
  companyId: String(r.company_id),
  namn: String(r.namn),
  typ: r.typ as MallTyp,
  bredd: Number(r.bredd),
  hojd: Number(r.hojd),
  ytor: (r.ytor as Yta[]) ?? [],
  ...(r.kalla ? { kalla: String(r.kalla) } : {}),
  ...(r.fotograf || r.ratt_kalla || r.ratt_till ? { ratt: { ...(r.fotograf ? { fotograf: String(r.fotograf) } : {}), ...(r.ratt_kalla ? { kalla: String(r.ratt_kalla) } : {}), ...(r.ratt_till ? { till: String(r.ratt_till) } : {}) } } : {}),
  ...(r.grupp ? { grupp: r.grupp as Uppstallningen } : {}),
  status: r.status as Mall["status"],
  updatedAt: new Date(r.updated_at as string).toISOString(),
});
const KOL = "id, company_id, namn, typ, bredd, hojd, ytor, kalla, status, updated_at, fotograf, ratt_kalla, to_char(ratt_till, 'YYYY-MM-DD') AS ratt_till, grupp";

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
  if (!m?.width || !m.height || !["jpeg", "png", "webp"].includes(m.format ?? "")) throw new VisaFel("Fotot ska vara JPEG, PNG eller WEBP.");
  if (foto.length > 25_000_000 || Math.max(m.width, m.height) > 8000) throw new VisaFel("Fotot är för stort (högst 25 MB och 8 000 px).");
  // Webbens färgrymd och rätt håll, en gång när fotot läggs in.
  const data = await sharp(foto).rotate().toColourspace("srgb").jpeg({ quality: 94 }).toBuffer();
  const ny = await sharp(data).metadata();
  return { data, typ: "image/jpeg", bredd: ny.width!, hojd: ny.height! };
}

export async function nyMall(m: { companyId: string; namn: string; typ: MallTyp; foto: Buffer; ytor: Yta[]; kalla?: string; ratt?: Ratt; grupp?: Uppstallningen }, anvandare: string, db?: Db): Promise<Mall> {
  const ytor = YtorSchema.parse(m.ytor);
  const f = await las(m.foto);
  const liten = m.typ === "detalj" && forLitenNarbild(f.bredd, f.hojd);
  if (liten) throw new VisaFel(liten);
  const [r] = await query(
    `INSERT INTO image_templates (id, company_id, namn, typ, foto, foto_typ, bredd, hojd, ytor, kalla, skapad_av, fotograf, ratt_kalla, ratt_till, ratt_at, grupp)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::date, CASE WHEN $15 THEN now() END, $16) RETURNING ${KOL}`,
    [newId("bm"), m.companyId, m.namn.trim().slice(0, 80), m.typ, f.data, f.typ, f.bredd, f.hojd, JSON.stringify(ytor), m.kalla ?? null, anvandare, ...rattrad(m.ratt), Boolean(m.ratt), m.grupp ? JSON.stringify(m.grupp) : null],
    db,
  );
  return till(r);
}

/** Rätten som den sparas. Ett datum som inte finns är ett fel, inte "för alltid". */
function rattrad(r: Ratt | undefined): [string | null, string | null, string | null] {
  const dag = r?.till ? Date.parse(`${r.till}T12:00:00Z`) : null;
  if (r?.till && (!/^\d{4}-\d{2}-\d{2}$/.test(r.till) || !Number.isFinite(dag) || new Date(dag!).toISOString().slice(0, 10) !== r.till)) throw new VisaFel("Datumet är fel.");
  return [r?.fotograf?.trim().slice(0, 200) || null, r?.kalla?.trim().slice(0, 200) || null, r?.till || null];
}

/** Rätten till en bild av flera foton: alla fotografer och källor, och den tidigaste sista dagen. */
export function gemensamRatt(ratter: readonly (Ratt | undefined)[]): Ratt | undefined {
  const med = ratter.filter((r): r is Ratt => Boolean(r));
  if (!med.length) return undefined;
  const lista = (v: (string | undefined)[]) => [...new Set(v.flatMap((x) => x?.split(", ") ?? []))].join(", ").slice(0, 200) || undefined;
  return { fotograf: lista(med.map((r) => r.fotograf)), kalla: lista(med.map((r) => r.kalla)), till: med.flatMap((r) => (r.till ? [r.till] : [])).sort()[0] };
}

const SATT_RATT = "UPDATE image_templates SET fotograf = $3, ratt_kalla = $4, ratt_till = $5::date, ratt_at = now(), updated_at = now() WHERE id = $1 AND company_id = $2";
/**
 * Ändrar rätten till fotot, och till närbilderna och grupperna som är gjorda av det: går rätten ut gäller det dem också.
 * Bilderna som redan är gjorda och mallens läge ändras inte.
 */
export async function sparaRatt(id: string, companyId: string, ratt: Ratt): Promise<Mall | null> {
  const rad = rattrad(ratt);
  return tx(async (db) => {
    const [r] = await query(`${SATT_RATT} RETURNING ${KOL}`, [id, companyId, ...rad], db);
    if (!r) return null;
    await query("UPDATE image_templates SET fotograf = $3, ratt_kalla = $4, ratt_till = $5::date, ratt_at = now() WHERE kalla = 'detalj:' || $1 AND company_id = $2", [id, companyId, ...rad], db);
    const grupper = (await query(`SELECT ${KOL} FROM image_templates WHERE company_id = $1 AND grupp -> 'delar' @> $2::jsonb`, [companyId, JSON.stringify([{ mall: id }])], db)).map(till);
    for (const g of grupper) {
      const mallar = [...new Set(g.grupp!.delar.map((d) => d.mall))];
      const kvar = (await query(`SELECT ${KOL} FROM image_templates WHERE company_id = $1 AND id = ANY($2)`, [companyId, mallar], db)).map(till);
      // En produkt vars mall är borttagen har sin rätt kvar i gruppen: då får den bara bli kortare.
      await query(SATT_RATT, [g.id, companyId, ...rattrad(gemensamRatt([...kvar.map((m) => m.ratt), ...(kvar.length < mallar.length ? [g.ratt] : [])]))], db);
    }
    return till(r);
  });
}

type Matt = Pick<Mall, "bredd" | "hojd">;
/** Ytan flyttad med sin produkt i en grupp: samma plats på produkten, i den nya bilden. */
function medProdukten(y: Yta, fran: NonNullable<Yta["lager"]>, dit: NonNullable<Yta["lager"]>, f: Matt, t: Matt): Yta {
  const r = (v: number) => Math.round(v * 100_000) / 100_000;
  const k = (dit.s * t.bredd) / (fran.s * f.bredd);
  const pt = ([x, v]: Pt): Pt => [r(dit.x + ((x - fran.x) * f.bredd * k) / t.bredd), r(dit.y + ((v - fran.y) * f.hojd * k) / t.hojd)];
  const [kx, ky] = [(f.bredd * k) / t.bredd, (f.hojd * k) / t.hojd];
  let yta: Yta["yta"];
  if ("quad" in y.yta) yta = { ...y.yta, quad: y.yta.quad.map(pt) as [Pt, Pt, Pt, Pt] };
  else {
    const [cx, cy] = pt([y.yta.cx, y.yta.cy]);
    yta = { ...y.yta, cx, cy, w: r(y.yta.w * kx), h: r(y.yta.h * ky), ...(y.yta.round ? { round: { r: r(y.yta.round.r * kx), e: y.yta.round.e } } : {}) };
  }
  return { ...y, yta, ...(y.mask ? { mask: y.mask.map((m) => m.map(pt)) } : {}), ...(y.klipp ? { klipp: y.klipp.map(pt) } : {}), lager: dit };
}

/**
 * Ytorna i en ombyggd grupp. En produkt som är kvar behåller sina ytor som de ändrats i verktyget – motivet, platsen,
 * maskerna och de tillagda – på sin nya plats; en ny produkt får ytorna från sin egen mall.
 */
export function gruppensYtor(nu: Matt & { ytor: readonly Yta[]; grupp: Uppstallningen }, ny: Matt & { ytor: readonly Yta[]; grupp: Uppstallningen; platser: readonly NonNullable<Yta["lager"]>[] }): Yta[] {
  // Samma produkt kan stå två gånger: då hör den till den som står närmast i sidled.
  const kvar = new Set(nu.grupp.delar.keys());
  const forut = ny.grupp.delar.map((d) => {
    const [nr] = [...kvar].filter((i) => nu.grupp.delar[i].mall === d.mall).sort((a, b) => Math.abs(nu.grupp.delar[a].x - d.x) - Math.abs(nu.grupp.delar[b].x - d.x));
    if (nr !== undefined) kvar.delete(nr);
    return nr;
  });
  const anvanda = new Set<string>();
  const ettId = (id: string) => {
    let [ut, n] = [id, 2];
    while (anvanda.has(ut)) ut = `${id.slice(0, 36)}-${n++}`;
    anvanda.add(ut);
    return ut;
  };
  const ut = ny.grupp.delar.flatMap((_, i): Yta[] => {
    const egna = ny.ytor.filter((y) => y.lager?.nr === i);
    const fran = forut[i] === undefined ? undefined : nu.ytor.filter((y) => y.lager?.nr === forut[i]);
    if (!fran) return egna.map((y) => ({ ...y, id: ettId(y.id) }));
    return fran.map((y) => {
      const id = y.id.replace(/^p\d+-/, `p${i + 1}-`);
      return { ...medProdukten(y, y.lager!, ny.platser[i], nu, ny), id: ettId(id), etikett: egna.find((e) => e.id === id)?.etikett ?? y.etikett };
    });
  });
  return ut.length ? ut : [...ny.ytor];
}

/** En grupp som byggts om: nytt foto och nya platser. Det som ändrats på ytorna följer med produkterna. */
export async function sparaGrupp(id: string, companyId: string, g: { namn: string; foto: Buffer; ytor: Yta[]; platser: NonNullable<Yta["lager"]>[]; grupp: Uppstallningen; ratt?: Ratt }, db?: Db): Promise<Mall | null> {
  const nu = await hamtaMall(id, companyId);
  if (!nu?.grupp) return null;
  const f = await las(g.foto);
  const ytor = YtorSchema.parse(gruppensYtor({ ...nu, grupp: nu.grupp }, { bredd: f.bredd, hojd: f.hojd, ytor: g.ytor, grupp: g.grupp, platser: g.platser }).slice(0, MAX_YTOR));
  const [r] = await query(
    `UPDATE image_templates SET namn = $3, foto = $4, foto_typ = $5, bredd = $6, hojd = $7, ytor = $8, grupp = $9, fotograf = $10, ratt_kalla = $11, ratt_till = $12::date, status = 'utkast', updated_at = now()
     WHERE id = $1 AND company_id = $2 RETURNING ${KOL}`,
    [id, companyId, g.namn.trim().slice(0, 80) || nu.namn, f.data, f.typ, f.bredd, f.hojd, JSON.stringify(ytor), JSON.stringify(g.grupp), ...rattrad(g.ratt)],
    db,
  );
  return r ? till(r) : null;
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

const VY: Record<Exclude<Vinkel, "fram">, { id: string; etikett: string; namn: string; zoner: string[]; motiv: Yta["motiv"] }> = {
  bak: { id: "rygg", etikett: "Ryggen", namn: "rygg", zoner: ["rygg"], motiv: "wordmark" },
  vanster: { id: "arm-v", etikett: "Vänster ärm", namn: "vänster sida", zoner: ["arm-v"], motiv: "marke" },
  hoger: { id: "arm-h", etikett: "Höger ärm", namn: "höger sida", zoner: ["arm-h"], motiv: "marke" },
};

/** Ytan i New Waves foto: den de ritat in, med gränsen och det som inte går att trycka på. Annars den i måttunderlaget. */
function nwgYta(nr: string, bild: NwgBild, vy: Vinkel): { ruta: Ruta; cm?: number; mask?: Yta["mask"]; klipp?: Yta["klipp"] } | null {
  const data = nwgData(nr);
  const zon = vy === "fram" ? undefined : data?.zoner.find((z) => z.vy === vy && VY[vy].zoner.includes(z.id) && z.granskad?.godkand !== false);
  const ruta = bild.yta ?? (zon ? iBild(zon, bild.ruta) : undefined);
  if (!ruta) return null;
  const grans = bild.ytor?.find((y) => y.typ === "grans");
  const ejtryck = bild.ytor?.filter((y) => y.typ === "ejtryck") ?? [];
  // Bredden på plagget framifrån och bakifrån är känd; från sidan räknas ytan i höjdled, som är densamma.
  const cm = !data ? undefined : vy === "fram" || vy === "bak" ? data.breddCm && (ruta.w / bild.ruta.w) * data.breddCm : data.hojdCm && (((ruta.h / bild.ruta.h) * data.hojdCm) * (ruta.w * bild.bredd)) / (ruta.h * bild.hojd);
  return { ruta, ...(cm ? { cm: Math.round(cm * 10) / 10 } : {}), ...(ejtryck.length ? { mask: ejtryck.map(horn) } : {}), ...(grans ? { klipp: horn(grans) } : {}) };
}

/**
 * Mallar ur New Waves egna produktfoton, en per plagg, färg och vy som har en yta: den rekommenderade ytan blir
 * mallens, "ej tryck" blir masker och gränsen klippytan. Framsidan hämtas från New Wave om den inte finns här; ryggen
 * och sidorna tas med när fotot redan ligger på volymen, och `saknas` är hur många som inte gör det. Redan importerade
 * foton hoppas över.
 */
export async function importeraNwg(companyId: string, anvandare: string, opts: { max?: number } = {}): Promise<{ nya: number; hoppade: number; saknas: number }> {
  const s = sortiment();
  if (!s) return { nya: 0, hoppade: 0, saknas: 0 };
  const finns = new Set((await query<{ kalla: string }>("SELECT kalla FROM image_templates WHERE company_id = $1 AND kalla IS NOT NULL", [companyId])).map((r) => r.kalla));
  let [nya, hoppade, saknas] = [0, 0, 0];
  for (const vy of VINKLAR)
    for (const plagg of s.plagg) {
      for (const farg of plagg.farger) {
        if (nya >= (opts.max ?? 400)) return { nya, hoppade, saknas };
        const bild = farg.bilder[vy];
        const kalla = `nwg:${plagg.nr}:${farg.kod}:${vy}`;
        const yta = bild && !finns.has(kalla) ? nwgYta(plagg.nr, bild, vy) : null;
        if (!yta) {
          hoppade++;
          continue;
        }
        const foto = await (vy === "fram" ? nwgFoto : lokaltNwgFoto)(plagg.nr, farg.kod, vy).catch(() => null);
        if (!foto) {
          hoppade++;
          saknas++;
          continue;
        }
        const v = vy === "fram" ? null : VY[vy];
        const ny: Yta = {
          id: v?.id ?? "brost",
          etikett: v?.etikett ?? "Bröstet",
          yta: { quad: horn(yta.ruta) },
          ...(yta.mask ? { mask: yta.mask } : {}),
          ...(yta.klipp ? { klipp: yta.klipp } : {}),
          metod: "tryck",
          mork: lum(farg.hex) < 110,
          mjuk: true,
          motiv: v?.motiv ?? "wordmark",
          fritt: true,
          ...(/^#[0-9A-F]{6}$/i.test(farg.hex) ? { plagg: farg.hex.toUpperCase() } : {}),
          ...(yta.cm ? { cm: yta.cm } : {}),
        };
        await nyMall({ companyId, namn: `${plagg.namn} · ${farg.namn}${v ? ` · ${v.namn}` : ""}`, typ: "studio", foto, ytor: [ny], kalla }, anvandare);
        nya++;
      }
    }
  return { nya, hoppade, saknas };
}

// ── En klubbs bild ──────────────────────────────────────────────────────────

/**
 * Vad som läggs på ytorna: ett av klubbens wordmarks eller en sparad design (`design`: designs.id, med designens egna
 * ändringar av tryckets delar), annars klubbens märke.
 */
export type Design = { wordmark?: string; design?: string };

/** Valet är bolagets eget: ett inbyggt wordmark eller ett av bolagets, och en design som bolaget äger. */
export async function bolagetsVal(design: Design, companyId: string): Promise<Design | null> {
  if (design.design) return (await getDesign(design.design, companyId)) ? { design: design.design } : null;
  if (design.wordmark) return (await bolagetsMall(design.wordmark, companyId)) ? { wordmark: design.wordmark } : null;
  return {};
}

/** Klubbens halsdukar i bolaget som en stickad yta kan ha fått (`halsduk` nedan), och de som tagits bort sedan dess. */
export const klubbensHalsdukar = (clubId: string, companyId: string) =>
  query<{ id: string; updated_at: Date; borttagen: boolean }>(
    "SELECT id, updated_at, status = 'borttagen' AS borttagen FROM club_products WHERE club_id = $1 AND kind = 'halsduk' AND status IN ('godkand', 'publicerad', 'borttagen') AND design_id IN (SELECT id FROM designs WHERE company_id = $2)",
    [clubId, companyId],
  );

/** Klubbens senast godkända eller publicerade halsduk i bolaget, som den stickas (för en stickad yta). */
async function halsduk(clubId: string, companyId: string, bredd = 2400): Promise<Buffer | null> {
  const [r] = await query<{ spec: Record<string, unknown> }>(
    "SELECT spec FROM club_products WHERE club_id = $1 AND kind = 'halsduk' AND status IN ('godkand', 'publicerad') AND design_id IN (SELECT id FROM designs WHERE company_id = $2) ORDER BY updated_at DESC LIMIT 1",
    [clubId, companyId],
  );
  const spec = r ? readSpec(r.spec) : null;
  return spec?.kind === "halsduk" ? scarfYta(spec, bredd).catch(() => null) : null;
}

/** Plaggets färg vid ytan: den som är känd, annars medianen av fotot innanför ytans hörn. */
export async function plaggfarg(y: Yta, foto: Buffer, bredd: number, hojd: number): Promise<string> {
  if (y.plagg) return y.plagg;
  if (y.egen) return y.egen.farg;
  return fargenIFotot(y, foto, bredd, hojd);
}

/** Medianen av fotot innanför ytans hörn. */
async function fargenIFotot(y: Yta, foto: Buffer, bredd: number, hojd: number): Promise<string> {
  const [xs, ys] = "quad" in y.yta ? [y.yta.quad.map((p) => p[0]), y.yta.quad.map((p) => p[1])] : [[y.yta.cx - y.yta.w / 2, y.yta.cx + y.yta.w / 2], [y.yta.cy - y.yta.h / 2, y.yta.cy + y.yta.h / 2]];
  const inne = (v: number, max: number) => Math.max(0, Math.min(max - 1, Math.round(v * max)));
  const [l, t] = [inne(Math.min(...xs), bredd), inne(Math.min(...ys), hojd)];
  const [w, h] = [Math.max(1, inne(Math.max(...xs), bredd) - l), Math.max(1, inne(Math.max(...ys), hojd) - t)];
  const px = await sharp(foto).extract({ left: l, top: t, width: w, height: h }).resize(24, 24, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const median = (c: number) => [...Array(576)].map((_, i) => px[i * 3 + c]).sort((a, b) => a - b)[288];
  return stadadPlaggfarg(median(0), median(1), median(2));
}

/**
 * Ytorna från ett liknande foto: platsen, formen, maskerna och motivet. Plaggets färg mäts på nytt, så att en ljus och
 * en mörk variant av samma plagg kan dela ytor.
 */
export async function kopieradeYtor(ytor: readonly Yta[], foto: Buffer): Promise<Yta[]> {
  const rak = await sharp(foto).rotate().toBuffer({ resolveWithObject: true });
  return Promise.all(
    ytor.map(async ({ plagg: _plagg, egen: _egen, lager: _lager, ...y }): Promise<Yta> => ({ ...y, fritt: true, mork: y.metod === "stick" || lum(await plaggfarg(y, rak.data, rak.info.width, rak.info.height)) < 110 })),
  );
}

/** Fotots längsta sida när motivet ska hålla för en affisch: mallar med sammansatta motiv, grupper och detaljer. */
export const SKARP = 3000;

/** En yta utan delar: wordmarket fyller den. */
const HELA: MotivDel[] = [{ id: "del-1", slag: "wordmark", x: 0, y: 0, w: 1, h: 1 }];

/** Mallen ritad för klubben: bilden (PNG i fotots format), och det som saknas eller bör ses över. `liten`: en snabb förhandsbild. `del`: `mall` och `foto` är en del av mallens foto (./detalj.ts `forhandsbild`), i andelar av det. */
export async function renderaForKlubb(mall: Mall, foto: Buffer, clubId: string, design: Design, o: { liten?: number; del?: Ruta } = {}): Promise<{ png: Buffer | null; undantag: string[]; clubName: string }> {
  const club = await pocClub(clubId);
  if (!club) return { png: null, undantag: ["Klubben finns inte i registret."], clubName: clubId };
  const egna = mall.ytor.some((y) => y.egen) ? await import("@/lib/egna/bildmallar") : null;
  await egna?.egnaInlasta();
  const undantag: string[] = [];
  const motiv: Record<string, Buffer | null> = {};
  const vektor = await clubVector(clubId).catch(() => undefined);
  let u: Underlag | null | undefined;
  const underlag = async () => (u === undefined ? (u = await underlagFor(clubId, mall.companyId)) : u);
  /** Samma motiv på flera plagg i en grupp ritas en gång. */
  const klara = new Map<string, Awaited<ReturnType<typeof komponera>>>();
  const ytor: Yta[] = [];
  const otydligt = "Märket är inte omritat som vektor och kan bli otydligt i stora format.";
  const oritat = vektor?.k !== "godkand" && !arEgetMarke(club.logo);
  for (const y of mall.ytor) {
    // Ett sammansatt motiv, en sparad design i stället för ett wordmark, eller ett wordmark där plaggets färg är känd:
    // ritas för den färgen, så att ett grönt wordmark inte försvinner på en röd tröja.
    const forFargen = y.motiv === "wordmark" && y.metod !== "stick" && !y.egen && Boolean(design.design || (design.wordmark && (y.plagg || y.fritt)));
    if (y.delar?.length || forFargen) {
      const plagg = await plaggfarg(y, foto, mall.bredd, mall.hojd);
      const b = await underlag();
      if (!b) {
        undantag.push("Klubben går inte att rita.");
        continue;
      }
      const delar: MotivDel[] = y.delar?.length ? y.delar : HELA;
      const kvot = Math.round(ytansKvot(y.yta, mall.bredd, mall.hojd) * 200) / 200;
      const enTon = egna?.iEnFarg(y, mall.companyId) ?? false;
      const nyckel = JSON.stringify([delar, plagg, y.delar ? kvot : 0, enTon]);
      let k = klara.get(nyckel);
      if (!k) {
        const sparad = !y.delar && design.design ? await getDesign(design.design, mall.companyId) : null;
        // Utan delar får motivet sin egen form, som förut: bara ett sammansatt motiv behöver ytans duk.
        const helt = !y.delar && !sparad && design.wordmark ? await wordmarkPa(design.wordmark, b, mall.companyId, plagg, {}) : null;
        k = helt ? { png: helt, undantag: [] } : sparad ? { png: await designPa(sparad, b, mall.companyId, plagg), undantag: [] } : await komponera(delar, kvot, b, { bolag: mall.companyId, plagg, enTon, ...(y.plagg ? {} : { iFotot: await fargenIFotot(y, foto, mall.bredd, mall.hojd) }), wordmark: design.wordmark, design: design.design, ...(o.liten ? { skala: Math.min(1, (o.liten * 1.2) / 2400) } : {}) });
        klara.set(nyckel, k);
      }
      if (y.metod === "stick" && k.png) k = { ...k, png: await stickad(k.png, y.cm) };
      motiv[y.id] = y.egen && egna && k.png ? await egna.iProduktensTeknik(y, k.png, mall.companyId) : k.png;
      undantag.push(...k.undantag);
      if (!k.png && !k.undantag.length) undantag.push("Designen gick inte att rita för klubben.");
      if (oritat && delar.some((d) => d.slag === "marke")) undantag.push(otydligt);
      // På allt utom nästan vita plagg täcker trycket tyget; på vita syns tyget igenom, som förut.
      ytor.push({ ...y, mork: y.mork || !taligtForMultiply(plagg) });
      continue;
    }
    const fritt = y.fritt && y.motiv === "marke" && y.metod !== "stick" ? await plaggfarg(y, foto, mall.bredd, mall.hojd) : null;
    ytor.push(fritt && !y.egen ? { ...y, mork: y.mork || !taligtForMultiply(fritt) } : y);
    // En yta på bolagets egen produkt (lib/egna) får motivet som det tillverkas.
    const eget = y.egen && egna ? await egna.egetMotiv(mall, y, clubId, design.wordmark, design.design ? await getDesign(design.design, mall.companyId) : null).catch(() => null) : null;
    if (eget) {
      motiv[y.id] = eget.png;
      if (eget.stopp) undantag.push(eget.stopp);
    } else if (y.metod === "stick") {
      // I en närbild syns maskorna: då behövs hela stickningens upplösning.
      motiv[y.id] = await halsduk(clubId, mall.companyId, mall.typ === "detalj" ? 7860 : 2400);
      if (!motiv[y.id]) undantag.push("Klubben har ingen godkänd halsduk.");
    } else if (y.motiv === "marke") {
      motiv[y.id] = fritt ? await frittMarke(clubId, { logo: club.logo, marke: (await underlag())?.klubb.marke }) : await marke(clubId, club.logo);
      if (!motiv[y.id]) undantag.push("Klubbens märke saknas.");
      else if (oritat) undantag.push(otydligt);
      if (fritt && motiv[y.id] && !(await synsMot(motiv[y.id]!, fritt))) undantag.push("Märket syns dåligt mot plagget.");
    } else {
      if (!design.wordmark) {
        undantag.push("Ingen design är vald för wordmarket.");
        continue;
      }
      motiv[y.id] = await readAsset(wordmarkUrlNu({ template: design.wordmark, icon: true, ornament: true }, clubId, y.mork ? "dark" : "light", 2400)).catch(() => null);
      if (!motiv[y.id]) undantag.push("Wordmarket gick inte att rita för klubben.");
    }
  }
  if (!Object.values(motiv).some(Boolean)) return { png: null, undantag: [...new Set(undantag)], clubName: club.name };
  const ny = Boolean(mall.grupp) || mall.typ === "detalj" || mall.ytor.some((y) => y.delar?.length);
  const tack = mall.grupp ? await tacken(mall, o.del) : undefined;
  const r = await rendera(foto, ytor, motiv, { ...(ny ? { minSida: SKARP } : {}), ...(o.liten ? { maxSida: o.liten } : {}), ...(mall.typ === "detalj" || o.del ? { utsnitt: true } : {}), ...(tack ? { tack } : {}) });
  return { png: r.png, undantag: [...new Set(undantag)], clubName: club.name };
}

/** Det som ligger framför varje ytas produkt i en gruppbild. */
async function tacken(mall: Mall, del?: Ruta): Promise<Record<string, Buffer>> {
  const nr = [...new Set(mall.ytor.flatMap((y) => (y.lager ? [y.lager.nr] : [])))];
  const rader = await query<{ nr: number; tack: Buffer }>("SELECT nr, tack FROM image_template_layers WHERE template_id = $1 AND nr = ANY($2)", [mall.id, nr]);
  const klipp = async (b: Buffer) => {
    if (!del) return b;
    const m = await sharp(b).metadata();
    const [W, H] = [m.width || 1, m.height || 1];
    return sharp(b).extract({ left: Math.round(del.x * W), top: Math.round(del.y * H), width: Math.min(W - Math.round(del.x * W), Math.round(del.w * W)), height: Math.min(H - Math.round(del.y * H), Math.round(del.h * H)) }).png({ compressionLevel: 1 }).toBuffer();
  };
  const per = new Map(await Promise.all(rader.map(async (r) => [r.nr, await klipp(r.tack)] as const)));
  return Object.fromEntries(mall.ytor.flatMap((y) => (y.lager && per.has(y.lager.nr) ? [[y.id, per.get(y.lager.nr)!]] : [])));
}
