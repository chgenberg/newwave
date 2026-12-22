import { nwgPlagg, sortiment } from "@/lib/nwg/sortiment";
import { type Db, query } from "@/lib/poc/db";
import { SCARF_SKU } from "@/lib/poc/catalog";
import { BOLAGETS } from "@/lib/register/klubbar";
import { artikelNyckel, klubbNyckel } from "./tolka";

/**
 * Vilken klubb och artikel en inläst rad gäller (krav U2 13.6). Det någon har rättat gäller först, sedan en säker
 * träff: klubbens id eller exakt namn när bara en klubb heter så, och artikelns nummer, streckkod eller exakta namn.
 * Det som inte är säkert gissas aldrig; det står som ohopparat med förslag, och någon väljer.
 */

export type Klubbkandidat = { id: string; namn: string; ort: string | null; sport: string | null; nycklar: string[]; medSortiment: boolean };

/** Klubbarna bolaget arbetar med, och de som redan har en produkt i bolaget. */
export async function klubbkandidater(bolag: string, db?: Db): Promise<Klubbkandidat[]> {
  const rader = await query<{ club_id: string; namn: string; reg_name: string | null; ort: string | null; sport: string | null; produktnamn: string | null; med: boolean }>(
    `WITH p AS (SELECT cp.club_id, min(cp.spec#>>'{club,name}') AS namn FROM club_products cp JOIN designs d ON d.id = cp.design_id WHERE d.company_id = $1 GROUP BY cp.club_id)
     SELECT club_registry.club_id, coalesce(name, reg_name, club_registry.club_id) AS namn, reg_name, coalesce(city, reg_municipality) AS ort, coalesce(NULLIF(sport, ''), reg_sport) AS sport, p.namn AS produktnamn, p.club_id IS NOT NULL AS med
     FROM club_registry LEFT JOIN p ON p.club_id = club_registry.club_id WHERE ${BOLAGETS("$1")} OR p.club_id IS NOT NULL
     UNION ALL SELECT p.club_id, coalesce(p.namn, p.club_id), NULL, NULL, NULL, p.namn, true FROM p WHERE NOT EXISTS (SELECT 1 FROM club_registry r WHERE r.club_id = p.club_id)`,
    [bolag],
    db,
  );
  return rader.map((r) => ({ id: r.club_id, namn: r.produktnamn ?? r.namn, ort: r.ort, sport: r.sport, medSortiment: r.med, nycklar: [...new Set([r.club_id, r.namn, r.reg_name, r.produktnamn].flatMap((n) => (n ? [klubbNyckel(n)] : [])))] }));
}

/** Klubben med exakt det namnet eller id:t: den enda, eller den enda med ett sortiment i bolaget. */
export function hittaKlubb(perNyckel: Map<string, Klubbkandidat[]>, text: string): Klubbkandidat | null {
  const traffar = perNyckel.get(klubbNyckel(text)) ?? [];
  const med = traffar.filter((k) => k.medSortiment);
  return traffar.length === 1 ? traffar[0] : med.length === 1 ? med[0] : null;
}

export function perNyckel(kandidater: Klubbkandidat[]): Map<string, Klubbkandidat[]> {
  const ut = new Map<string, Klubbkandidat[]>();
  for (const k of kandidater) for (const n of k.nycklar) (ut.get(n) ?? ut.set(n, []).get(n)!).push(k);
  return ut;
}

export type Artikel = { sku: string; namn: string };
export type Artikelregister = { perSku: Map<string, Artikel>; perNamn: Map<string, Artikel[]>; perGtin: Map<string, Artikel> };

/** Bolagets artiklar, också de egna produkterna som ingen klubb har än, och New Waves blankplagg. */
export async function artikelregister(bolag: string, db?: Db): Promise<Artikelregister> {
  const egna = await query<{ sku: string; namn: string }>(
    `SELECT cp.sku, min(CASE WHEN cp.kind = 'halsduk' THEN 'Stickad klubbhalsduk' ELSE coalesce(cp.spec#>>'{product,name}', cp.title) END) AS namn FROM club_products cp JOIN designs d ON d.id = cp.design_id WHERE d.company_id = $1 GROUP BY cp.sku
     UNION ALL SELECT ep.sku, ep.data->>'namn' FROM egna_produkter ep WHERE ep.company_id = $1 AND NOT EXISTS (SELECT 1 FROM club_products cp JOIN designs d ON d.id = cp.design_id WHERE d.company_id = $1 AND cp.sku = ep.sku)`,
    [bolag],
    db,
  );
  const alla: Artikel[] = [...egna, ...(sortiment()?.plagg ?? []).filter((p) => !egna.some((e) => e.sku === p.nr)).map((p) => ({ sku: p.nr, namn: p.namn }))];
  const perNamn = new Map<string, Artikel[]>();
  for (const a of alla) (perNamn.get(artikelNyckel(a.namn)) ?? perNamn.set(artikelNyckel(a.namn), []).get(artikelNyckel(a.namn))!).push(a);
  const perSku = new Map(alla.map((a) => [artikelNyckel(a.sku), a]));
  const perGtin = new Map<string, Artikel>();
  for (const p of sortiment()?.plagg ?? []) for (const g of Object.values(p.skuer)) if (g) perGtin.set(String(g).replace(/^0+/, ""), perSku.get(artikelNyckel(p.nr))!);
  return { perSku, perNamn, perGtin };
}

/** Artikeln med exakt det numret, storlekens nummer ("3410010-100-4"), streckkoden eller namnet. */
export function hittaArtikel(r: Artikelregister, artikel: string, titel?: string): Artikel | null {
  const n = artikelNyckel(artikel);
  const direkt = r.perSku.get(n);
  if (direkt) return direkt;
  const nr = /^(\d{5,9})[-_ .]/.exec(n)?.[1];
  if (nr && r.perSku.has(nr)) return r.perSku.get(nr)!;
  if (nr && nwgPlagg(nr)) return { sku: nr, namn: nwgPlagg(nr)!.namn };
  if (/^\d{12,14}$/.test(n)) {
    const g = r.perGtin.get(n.replace(/^0+/, ""));
    if (g) return g;
  }
  if (n === artikelNyckel(SCARF_SKU)) return { sku: SCARF_SKU, namn: "Stickad klubbhalsduk" };
  for (const t of [n, ...(titel ? [artikelNyckel(titel)] : [])]) {
    const namn = r.perNamn.get(t) ?? [];
    if (namn.length === 1) return namn[0];
  }
  return null;
}

// ── Förslagen ───────────────────────────────────────────────────────────────

const par = (s: string) => {
  const t = ` ${s} `;
  return Array.from({ length: t.length - 1 }, (_, i) => t.slice(i, i + 2));
};
/** Hur lika två texter är, 0–1 (Dices mått på bokstavsparen). */
export function likhet(a: string, b: string): number {
  if (a === b) return 1;
  const [x, y] = [par(a), par(b)];
  const kvar = new Map<string, number>();
  for (const p of x) kvar.set(p, (kvar.get(p) ?? 0) + 1);
  let lika = 0;
  for (const p of y) {
    const n = kvar.get(p) ?? 0;
    if (n > 0) lika++, kvar.set(p, n - 1);
  }
  return (2 * lika) / (x.length + y.length);
}

/** `troligt`: så likt att det går att välja med ett klick. Resten visas bara i listan. */
export type Forslag = { id: string; namn: string; under: string; troligt?: boolean };

const TROLIGT = 0.8;
/** Bara det bästa förslaget, och bara när inget annat är nästan lika likt. */
const troligt = (alla: { p: number }[], i: number) => i === 0 && alla[0].p >= TROLIGT && alla[0].p - (alla[1]?.p ?? 0) >= 0.08;

// "Sportklubb" och "SK" är samma sak när två namn jämförs.
const FORKORTAT: [RegExp, string][] = [
  [/\bsportklubb(en)?\b/g, "sk"],
  [/\bbollklubb(en)?\b/g, "bk"],
  [/\bidrottsf[öo]rening(en)?\b/g, "if"],
  [/\bidrottsklubb(en)?\b/g, "ik"],
  [/\bidrottss[äa]llskap(et)?\b/g, "is"],
  [/\bfotbollsklubb(en)?\b/g, "fk"],
  [/\bfotbollsf[öo]rening(en)?\b/g, "ff"],
];
const forkorta = (s: string) => FORKORTAT.reduce((t, [vad, kort]) => t.replace(vad, kort), s);

export function klubbforslag(kandidater: Klubbkandidat[], text: string, max = 4): Forslag[] {
  const n = forkorta(klubbNyckel(text));
  return kandidater
    .map((k) => ({ k, p: Math.max(...k.nycklar.map(forkorta).map((x) => likhet(n, x) + (x.startsWith(n) || n.startsWith(x) ? 0.15 : 0))) + (k.medSortiment ? 0.05 : 0) }))
    .filter((x) => x.p >= 0.5)
    .sort((a, b) => b.p - a.p || a.k.namn.localeCompare(b.k.namn, "sv"))
    .slice(0, max)
    .map(({ k }, i, alla) => ({ id: k.id, namn: k.namn, under: [k.ort, k.sport].filter(Boolean).join(" · "), troligt: troligt(alla, i) }));
}

export function artikelforslag(r: Artikelregister, artikel: string, titel: string, max = 4): Forslag[] {
  const texter = [...new Set([artikelNyckel(titel), artikelNyckel(artikel)])];
  return [...r.perSku.values()]
    .map((a) => ({ a, p: Math.max(...texter.map((t) => Math.max(likhet(t, artikelNyckel(a.namn)), likhet(t, artikelNyckel(a.sku))))) }))
    .filter((x) => x.p >= 0.45)
    .sort((x, y) => y.p - x.p || x.a.namn.localeCompare(y.a.namn, "sv"))
    .slice(0, max)
    .map(({ a }, i, alla) => ({ id: a.sku, namn: a.namn, under: a.sku, troligt: troligt(alla, i) }));
}
