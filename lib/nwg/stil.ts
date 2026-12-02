import JSZip from "jszip";
import { pocClub, readSpec, type GarmentSpec } from "@/lib/poc/build";
import { baseById } from "@/lib/poc/catalog";
import { query, tx } from "@/lib/poc/db";
import { getClubProduct, listClubProducts } from "@/lib/poc/store";
import type { ClubProduct } from "@/lib/poc/types";
import { isNwgBase } from "./bas";
import { nwgPutStyle } from "./client";
import { nwgLage } from "./config";
import { nwgUnderlag, sha256, type NwgUnderlag } from "./filer";
import { granskaZon } from "./granska";
import { kontrolleraData, nwgReferens, REFERENS, stilData } from "./mappning";
import { nwgPlagg } from "./sortiment";

/**
 * Stilarna: klubbprodukterna på New Waves blankplagg, förberedda för `PUT /styles/{referens}/{produktnummer}`.
 * Att förbereda en stil är att bygga allt som skulle skickas – tryckfilen, placeringsbilden, produktbilderna och
 * JSON:en – och kontrollera det. Resultatet sparas här, med ett fingeravtryck av filerna. Filerna själva sparas inte:
 * de byggs om ur klubbproduktens specifikation när någon hämtar paketet, som produktionsfilerna i övrigt.
 *
 * Inget skickas härifrån så länge NWG_SEND inte är satt (se lib/nwg/client.ts).
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS nwg_styles (
  club_product_id text PRIMARY KEY,
  referens text NOT NULL,
  produktnummer text NOT NULL,
  club_id text NOT NULL,
  design_id text NOT NULL,
  status text NOT NULL,
  problem jsonb NOT NULL DEFAULT '[]',
  data jsonb,
  filer jsonb NOT NULL DEFAULT '[]',
  matt jsonb,
  fingeravtryck text,
  prepared_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  svar jsonb
);
CREATE INDEX IF NOT EXISTS nwg_styles_design ON nwg_styles (design_id);
CREATE INDEX IF NOT EXISTS nwg_styles_club ON nwg_styles (club_id);
`;
const g = globalThis as unknown as { nwgStilSchema?: { sql: string; ready: Promise<void> } };
function ready(): Promise<void> {
  if (g.nwgStilSchema?.sql !== SCHEMA) {
    const run = tx(async (db) => {
      await query("SELECT pg_advisory_xact_lock(4711020)", [], db);
      await query(SCHEMA, [], db);
    });
    g.nwgStilSchema = { sql: SCHEMA, ready: run };
    run.catch(() => {
      if (g.nwgStilSchema?.ready === run) g.nwgStilSchema = undefined;
    });
  }
  return g.nwgStilSchema!.ready;
}
const q = async (sql: string, params: unknown[] = []) => {
  await ready();
  return query(sql, params);
};

/** "förberedd": allt är byggt och kontrollerat. "anmärkning": byggt, men kontrollen har något att säga. "fel": gick inte att bygga. */
export type StilStatus = "förberedd" | "anmärkning" | "fel" | "uppladdad";
export type StilFil = { namn: string; etikett: string; typ: string; bytes: number; sha256: string };
export type NwgStil = {
  clubProductId: string;
  referens: string;
  produktnummer: string;
  clubId: string;
  designId: string;
  status: StilStatus;
  problem: string[];
  data: Record<string, unknown> | null;
  filer: StilFil[];
  matt: { breddCm: number; hojdCm: number; yta: string; farg: string; fargkod: string; vektor: boolean; granskad: string; marke?: string } | null;
  preparedAt: string;
  sentAt?: string;
};

const toStil = (r: Record<string, unknown>): NwgStil => ({
  clubProductId: String(r.club_product_id),
  referens: String(r.referens),
  produktnummer: String(r.produktnummer),
  clubId: String(r.club_id),
  designId: String(r.design_id),
  status: r.status as StilStatus,
  problem: (r.problem as string[]) ?? [],
  data: (r.data as Record<string, unknown>) ?? null,
  filer: (r.filer as StilFil[]) ?? [],
  matt: (r.matt as NwgStil["matt"]) ?? null,
  preparedAt: new Date(r.prepared_at as string).toISOString(),
  ...(r.sent_at ? { sentAt: new Date(r.sent_at as string).toISOString() } : {}),
});

/** Klubbprodukten ligger på ett av New Waves blankplagg. */
export function arNwgProdukt(p: Pick<ClubProduct, "kind" | "spec">): GarmentSpec | null {
  const spec = p.kind === "plagg" ? readSpec(p.spec) : null;
  if (!spec || spec.kind !== "plagg") return null;
  const base = baseById(spec.product.baseId);
  return base && isNwgBase(base) ? spec : null;
}

type Byggd = { underlag: NwgUnderlag; referens: string; data: ReturnType<typeof stilData>; problem: string[]; granskad: string };

/** Bygger allt som skulle skickas för klubbprodukten, och kontrollerar det. */
async function bygg(p: ClubProduct, spec: GarmentSpec): Promise<Byggd> {
  const underlag = await nwgUnderlag(spec);
  const plagg = nwgPlagg(underlag.nr)!;
  const club = await pocClub(p.clubId);
  const referens = nwgReferens(p.clubId, p.designId, p.variant);
  const problem = [...underlag.kontroll.problem];
  if (!REFERENS.test(referens) || referens.length > 100) problem.push(`Referensen ${referens} följer inte New Waves regler`);
  // Bildgranskaren tittar på ytan i just den här färgens foto. Utan besked gäller ytans grundgranskning.
  const g = await granskaZon(underlag.nr, underlag.farg.kod, underlag.tryck.zon);
  if (g && !g.godkand) problem.push(`Bildgranskningen stoppar ytan i ${underlag.farg.namn}: ${g.motivering}`);
  const granskad = g ? (g.godkand ? "godkänd i färgen" : "stoppad i färgen") : underlag.tryck.zon.granskad ? "godkänd på grundfotot" : "inte bildgranskad";
  const namn = (typ: string) => underlag.filer.filter((f) => f.typ === typ).map((f) => f.namn);
  const data = stilData({
    butik: nwgLage().butik,
    klubb: { id: p.clubId, namn: club?.name ?? spec.club.name, idrott: club?.sport ?? "" },
    plagg,
    farg: underlag.farg,
    tryckfil: namn("tryck")[0],
    placeringsfil: namn("placering")[0],
    produktbilder: namn("produktbild"),
    breddCm: underlag.breddCm,
    hojdCm: underlag.hojdCm,
  });
  if (!data.skus.length) problem.push(`Färgen ${underlag.farg.namn} finns inte i någon storlek hos New Wave`);
  problem.push(...kontrolleraData(data));
  return { underlag, referens, data, problem, granskad };
}

/** Förbereder klubbprodukten för New Wave och sparar resultatet. Kastar inte: ett fel blir stilens status. */
export async function forberedStil(p: ClubProduct): Promise<NwgStil | null> {
  const spec = arNwgProdukt(p);
  if (!spec) return null;
  let row: unknown[];
  try {
    const b = await bygg(p, spec);
    const filer: StilFil[] = b.underlag.filer.map((f) => ({ namn: f.namn, etikett: f.etikett, typ: f.typ, bytes: f.data.length, sha256: sha256(f.data) }));
    const matt = { breddCm: b.underlag.breddCm, hojdCm: b.underlag.hojdCm, yta: b.underlag.tryck.zon.yta, farg: b.underlag.farg.namn, fargkod: b.underlag.farg.kod, vektor: b.underlag.vektor, granskad: b.granskad, marke: b.underlag.marke ? (b.underlag.marke.typ === "vektor" ? "märket som vektor" : `märket som bild, ${b.underlag.marke.dpi} dpi`) : "" };
    const finger = sha256(Buffer.from(JSON.stringify([b.data, filer.map((f) => [f.namn, f.sha256])])));
    row = [p.id, b.referens, b.underlag.nr, p.clubId, p.designId, b.problem.length ? "anmärkning" : "förberedd", JSON.stringify(b.problem), JSON.stringify(b.data), JSON.stringify(filer), JSON.stringify(matt), finger];
  } catch (e) {
    const text = e instanceof Error ? e.message : "Okänt fel";
    console.error(`nwg/stil ${p.id}: gick inte att förbereda –`, text);
    row = [p.id, nwgReferens(p.clubId, p.designId, p.variant), spec.product.sku, p.clubId, p.designId, "fel", JSON.stringify([text.slice(0, 300)]), null, "[]", null, null];
  }
  const [r] = await q(
    `INSERT INTO nwg_styles (club_product_id, referens, produktnummer, club_id, design_id, status, problem, data, filer, matt, fingeravtryck, prepared_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11, now())
     ON CONFLICT (club_product_id) DO UPDATE SET referens = EXCLUDED.referens, produktnummer = EXCLUDED.produktnummer, status = EXCLUDED.status, problem = EXCLUDED.problem,
       data = EXCLUDED.data, filer = EXCLUDED.filer, matt = EXCLUDED.matt, fingeravtryck = EXCLUDED.fingeravtryck, prepared_at = now()
     RETURNING *`,
    row,
  );
  return toStil(r);
}

/**
 * Förbereder de publicerade klubbprodukterna på New Waves blankplagg, högst `max` åt gången och några i taget
 * (varje stil ritar en PDF och flera bilder). Med `bara: "nya"` hoppas de som redan är förberedda över.
 */
export async function forberedPublicerade(f: { designId?: string; clubId?: string; max?: number; bara?: "nya" | "alla" } = {}): Promise<{ gjorda: number; kvar: number; forberedda: number; anmarkningar: number; fel: number }> {
  const alla = (await listClubProducts({ designId: f.designId, clubId: f.clubId, status: "publicerad" })).filter((p) => arNwgProdukt(p));
  const klara = new Set(f.bara === "alla" ? [] : (await q("SELECT club_product_id FROM nwg_styles WHERE club_product_id = ANY($1)", [alla.map((p) => p.id)])).map((r) => String(r.club_product_id)));
  const kvar = alla.filter((p) => !klara.has(p.id));
  const nu = kvar.slice(0, Math.max(1, Math.min(f.max ?? 12, 60)));
  const out: NwgStil[] = [];
  for (let i = 0; i < nu.length; i += 3) out.push(...(await Promise.all(nu.slice(i, i + 3).map((p) => forberedStil(p)))).flatMap((s) => (s ? [s] : [])));
  const n = (s: StilStatus) => out.filter((x) => x.status === s).length;
  return { gjorda: out.length, kvar: kvar.length - nu.length, forberedda: n("förberedd"), anmarkningar: n("anmärkning"), fel: n("fel") };
}

export async function stil(clubProductId: string): Promise<NwgStil | null> {
  const [r] = await q("SELECT * FROM nwg_styles WHERE club_product_id = $1", [clubProductId]);
  return r ? toStil(r) : null;
}

export async function stilar(f: { designId?: string; clubId?: string; limit?: number } = {}): Promise<NwgStil[]> {
  const rows = await q("SELECT * FROM nwg_styles WHERE ($1::text IS NULL OR design_id = $1) AND ($2::text IS NULL OR club_id = $2) ORDER BY prepared_at DESC LIMIT $3", [f.designId ?? null, f.clubId ?? null, Math.min(f.limit ?? 50, 500)]);
  return rows.map(toStil);
}

/** Hur många stilar som är förberedda, har anmärkningar eller fel, och hur många publicerade plagg som väntar. */
export async function stilLage(): Promise<{ forberedda: number; anmarkningar: number; fel: number; uppladdade: number; vantar: number }> {
  const rows = await q("SELECT status, count(*)::int AS n FROM nwg_styles GROUP BY status");
  const n = (s: StilStatus) => Number(rows.find((r) => r.status === s)?.n ?? 0);
  const publicerade = (await listClubProducts({ status: "publicerad" })).filter((p) => arNwgProdukt(p));
  const klara = new Set((await q("SELECT club_product_id FROM nwg_styles")).map((r) => String(r.club_product_id)));
  return { forberedda: n("förberedd"), anmarkningar: n("anmärkning"), fel: n("fel"), uppladdade: n("uppladdad"), vantar: publicerade.filter((p) => !klara.has(p.id)).length };
}

/** Allt som skulle skickas för klubbprodukten, byggt på nytt: JSON:en och filerna. */
export async function stilUnderlag(clubProductId: string): Promise<(Byggd & { produkt: ClubProduct }) | null> {
  const p = await getClubProduct(clubProductId);
  const spec = p ? arNwgProdukt(p) : null;
  return p && spec ? { ...(await bygg(p, spec)), produkt: p } : null;
}

/** Paketet att titta på: precis det som skulle gå i anropet, som en zip med en förklaring. */
export async function stilPaket(clubProductId: string): Promise<{ namn: string; data: Buffer } | null> {
  const b = await stilUnderlag(clubProductId);
  if (!b) return null;
  const zip = new JSZip();
  zip.file("data.json", JSON.stringify(b.data, null, 2));
  for (const f of b.underlag.filer) zip.file(f.namn, f.data);
  zip.file(
    "LAS-MIG.txt",
    [
      `${b.produkt.title}`,
      "",
      `Det här är allt som skulle skickas till New Wave för produkten. Inget är skickat.`,
      `Anropet: PUT /styles/${b.referens}/${b.underlag.nr} som multipart/form-data, med data.json i fältet "data" och filerna bredvid.`,
      "",
      `Tryck: ${b.underlag.tryck.zon.yta.toLowerCase()}, ${b.underlag.breddCm.toLocaleString("sv-SE")} × ${b.underlag.hojdCm.toLocaleString("sv-SE")} cm, ${b.underlag.vektor ? "vektor" : "bild"}.`,
      `Plagg: ${b.underlag.nr}, färg ${b.underlag.farg.kod} ${b.underlag.farg.namn}.`,
      `Bildgranskning: ${b.granskad}.`,
      "",
      b.problem.length ? `Kontrollen har ${b.problem.length} anmärkning${b.problem.length === 1 ? "" : "ar"}:` : "Kontrollen har inga anmärkningar.",
      ...b.problem.map((x) => `- ${x}`),
      "",
      "data.json följer New Waves exempel från 2 december 2026 (lib/nwg/mappning.ts).",
    ].join("\n"),
  );
  return { namn: `${b.referens}-${b.underlag.nr}.zip`, data: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) };
}

/**
 * Laddar upp stilen till New Wave, eller kontrollerar den där med `dryRun` (inget sparas). Avstängt tills NWG_SEND är
 * satt – `dryrun` för kontrollen, `1` för uppladdningen: `nwgPutStyle` kastar annars innan något lämnar oss.
 */
export async function laddaUppStil(clubProductId: string, opts: { dryRun: boolean }): Promise<{ status: number; body: unknown }> {
  const b = await stilUnderlag(clubProductId);
  if (!b) throw new Error("Klubbprodukten ligger inte på ett av New Waves blankplagg");
  if (b.problem.length) throw new Error(`Stilen har anmärkningar och skickas inte: ${b.problem[0]}`);
  const form = new FormData();
  form.append("data", JSON.stringify(b.data));
  for (const f of b.underlag.filer) form.append(f.namn, new Blob([new Uint8Array(f.data)], { type: f.mime }), f.namn);
  const svar = await nwgPutStyle(b.referens, b.underlag.nr, form, opts);
  if (!opts.dryRun && svar.status >= 200 && svar.status < 300) await q("UPDATE nwg_styles SET status = 'uppladdad', sent_at = now(), svar = $2::jsonb WHERE club_product_id = $1", [clubProductId, JSON.stringify(svar.body ?? null)]);
  return svar;
}
