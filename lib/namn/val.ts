import { baseProduct, catalogProduct } from "@/lib/poc/catalog";
import { type Db, query } from "@/lib/poc/db";
import { textStopp } from "@/lib/halsduk/ord";
import { isNwgBase, nwgNr } from "@/lib/nwg/bas";
import type { ClubProduct } from "@/lib/poc/types";
import { type NamnNummer, NamnNummerSchema, type Personlig, type PersonligtTryck, rensaNamnNummer } from "./regler";
import { exempel, kontrolleraTryck, namnbild, tryckplagg } from "./tryck";

/**
 * Tillvalet namn och nummer per design och plagg (tabellen namn_nummer_val). En inställning för en klubb går före den
 * för alla klubbar, och kan stänga av tillvalet för klubben. Utan rad finns inget tillval.
 */

type Rad = { designId: string; sku: string; clubId: string; data: (NamnNummer & { av?: undefined }) | { av: true } };
export type NamnVal = { sku: string; clubId: string | null; val: NamnNummer | null };

const COLS = 'design_id AS "designId", sku, club_id AS "clubId", data';
const lasVal = (data: unknown): NamnNummer | null => {
  const p = NamnNummerSchema.safeParse(data);
  return p.success ? p.data : null;
};

/** Artikelnumret på ett av New Waves blankplagg → deras produktnummer. Null för allt som inte trycks med DTF. */
export function plaggnr(sku: string): string | null {
  const p = catalogProduct(sku);
  const base = p ? baseProduct(p) : undefined;
  return base && isNwgBase(base) ? nwgNr(base.id) : null;
}

/** Designens inställningar: `clubId` null gäller alla klubbar, `val` null är avstängt för den klubben. */
export async function designensNamnval(designId: string, db?: Db): Promise<NamnVal[]> {
  const rader = await query<Rad>(`SELECT ${COLS} FROM namn_nummer_val WHERE design_id = $1 ORDER BY sku, club_id`, [designId], db);
  return rader.map((r) => ({ sku: r.sku, clubId: r.clubId || null, val: "av" in r.data && r.data.av ? null : lasVal(r.data) }));
}

type Produkt = Pick<ClubProduct, "id" | "designId" | "clubId" | "sku" | "kind">;

/** Tillvalet för varje produkt som har ett, i en fråga. */
export async function produkternasNamnval(produkter: Produkt[]): Promise<Map<string, NamnNummer>> {
  const plagg = produkter.filter((p) => p.kind === "plagg");
  const ut = new Map<string, NamnNummer>();
  if (!plagg.length) return ut;
  const rader = await query<Rad>(`SELECT ${COLS} FROM namn_nummer_val WHERE design_id = ANY($1)`, [[...new Set(plagg.map((p) => p.designId))]]);
  if (!rader.length) return ut;
  const av = new Map(rader.map((r) => [`${r.designId}\n${r.sku}\n${r.clubId}`, r.data]));
  for (const p of plagg) {
    const data = av.get(`${p.designId}\n${p.sku}\n${p.clubId}`) ?? av.get(`${p.designId}\n${p.sku}\n`);
    const val = data && !("av" in data && data.av) ? lasVal(data) : null;
    if (val && plaggnr(p.sku)) ut.set(p.id, val);
  }
  return ut;
}
export const produktensNamnval = async (p: Produkt): Promise<NamnNummer | null> => (await produkternasNamnval([p])).get(p.id) ?? null;

/** Sparar tillvalet för designen på plagget: för alla klubbar, eller en. Null tar bort det (för en klubb: stänger av det där). */
export async function sparaNamnval(v: { designId: string; sku: string; clubId?: string | null; val: NamnNummer | null; bolag: string; vem: string }, db?: Db): Promise<void> {
  const klubb = v.clubId ?? "";
  if (!v.val && !klubb) {
    await query("DELETE FROM namn_nummer_val WHERE design_id = $1 AND sku = $2 AND club_id = ''", [v.designId, v.sku], db);
    return;
  }
  await query(
    `INSERT INTO namn_nummer_val (design_id, sku, club_id, company_id, data, andrad_av) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (design_id, sku, club_id) DO UPDATE SET data = EXCLUDED.data, andrad_av = EXCLUDED.andrad_av, andrad_at = now()`,
    [v.designId, v.sku, klubb, v.bolag, JSON.stringify(v.val ?? { av: true }), v.vem],
    db,
  );
}

/** Klubbens egen inställning tas bort: klubben följer den för alla igen. */
export const taBortKlubbensNamnval = (designId: string, sku: string, clubId: string) => query("DELETE FROM namn_nummer_val WHERE design_id = $1 AND sku = $2 AND club_id = $3 AND $3 <> ''", [designId, sku, clubId]);

/** Den nya versionen av en design får samma tillval som den gamla. */
export const kopieraNamnval = (fran: string, till: string, db?: Db) =>
  query(
    `INSERT INTO namn_nummer_val (design_id, sku, club_id, company_id, data, andrad_av) SELECT $2, sku, club_id, company_id, data, andrad_av FROM namn_nummer_val WHERE design_id = $1
     ON CONFLICT DO NOTHING`,
    [fran, till],
    db,
  );

type Hel = Produkt & Pick<ClubProduct, "spec">;

export type NamnSvar = { ok: true; personlig: PersonligtTryck } | { ok: false; fel: string };

/**
 * Beställarens namn och nummer på produkten: rensade, prövade och med trycket som det ska sparas i ordern. Tomma fält
 * ger null: plagget beställs utan namn, som förut.
 */
export async function provaNamn(produkt: Hel, personlig: { namn?: unknown; nummer?: unknown } | null | undefined, bolag: string | null, val?: NamnNummer | null): Promise<NamnSvar | null> {
  const ifyllt = String(personlig?.namn ?? "").trim() || String(personlig?.nummer ?? "").trim();
  if (!ifyllt) return null;
  const v = val === undefined ? await produktensNamnval(produkt) : val;
  const plagg = v ? tryckplagg(produkt.spec) : null;
  if (!v || !plagg) return { ok: false, fel: "Produkten har inget namn eller nummer." };
  const p = rensaNamnNummer(personlig, v);
  if (!p) return null;
  if ("fel" in p) return { ok: false, fel: p.fel };
  const sparrad = await textStopp(bolag, [p.namn, p.nummer]);
  if (sparrad) return { ok: false, fel: sparrad };
  const k = await kontrolleraTryck(plagg, v, p, bolag);
  return k.ok ? { ok: true, personlig: { ...p, tryck: k.tryck } } : { ok: false, fel: k.fel };
}

/** Förhandsbilden av plagget med namnet och numret, eller med ett exempel när inget är ifyllt. */
export async function namnetsBild(produkt: Hel, personlig: { namn?: unknown; nummer?: unknown } | null, bolag: string | null, size: number, val?: NamnNummer | null): Promise<{ bild: Buffer } | { fel: string; status: number }> {
  const v = val === undefined ? await produktensNamnval(produkt) : val;
  const plagg = v ? tryckplagg(produkt.spec) : null;
  if (!v || !plagg) return { fel: "Produkten har inget namn eller nummer.", status: 404 };
  const p: Personlig | { fel: string } = rensaNamnNummer(personlig, v) ?? exempel(v);
  if ("fel" in p) return { fel: p.fel, status: 400 };
  const sparrad = personlig ? await textStopp(bolag, [p.namn, p.nummer]) : null;
  if (sparrad) return { fel: sparrad, status: 400 };
  const k = await kontrolleraTryck(plagg, v, p, bolag);
  if (!k.ok) return { fel: k.fel, status: 400 };
  const bild = await namnbild(plagg, k.ritade, size);
  return bild ? { bild } : { fel: "Förhandsbilden gick inte att göra.", status: 500 };
}
