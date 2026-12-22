import { query } from "@/lib/poc/db";
import { klubbnamn } from "./dashboard";

/** Klubbarna och artiklarna som finns i bolagets siffror: de som har en shop eller har sålt något. Till filtret. */
export type Traff = { id: string; namn: string };

/** De inlästa raderna som räknas: inte ersatta, avbrutna eller bortvalda. */
const RAKNAS = "aktiv AND NOT avbruten AND NOT hoppad";

const KLUBBAR = `SELECT cp.club_id FROM club_products cp JOIN designs d ON d.id = cp.design_id WHERE d.company_id = $1
  UNION SELECT club_id FROM orders WHERE company_id = $1 UNION SELECT club_id FROM b2b_orders WHERE company_id = $1
  UNION SELECT club_id FROM salj_rader WHERE company_id = $1 AND ${RAKNAS} AND club_id IS NOT NULL`;

/** Har klubben en produkt, en order eller en inläst rad i bolaget? */
export const harSiffror = async (bolag: string, klubb: string): Promise<boolean> => (await query(`SELECT 1 FROM (${KLUBBAR}) k WHERE club_id = $2 LIMIT 1`, [bolag, klubb])).length > 0;

const borjar = (q: string) => (a: Traff, b: Traff) => Number(b.namn.toLowerCase().startsWith(q)) - Number(a.namn.toLowerCase().startsWith(q)) || a.namn.localeCompare(b.namn, "sv");

export async function sokRapportKlubb(bolag: string, q: string, limit = 40): Promise<Traff[]> {
  const s = q.trim().toLowerCase();
  const ids = (await query<{ club_id: string }>(KLUBBAR, [bolag])).map((r) => r.club_id);
  const namn = await klubbnamn(ids, bolag);
  return ids
    .map((id) => ({ id, namn: namn.get(id) ?? id }))
    .filter((k) => !s || k.namn.toLowerCase().includes(s) || k.id.includes(s))
    .sort(borjar(s))
    .slice(0, limit);
}

export async function sokArtikel(bolag: string, q: string, limit = 40): Promise<Traff[]> {
  const s = q.trim().toLowerCase();
  const rader = await query<{ sku: string; titel: string }>(
    `SELECT sku, min(titel) AS titel FROM (
       SELECT cp.sku, CASE WHEN cp.kind = 'halsduk' THEN 'Stickad klubbhalsduk' ELSE coalesce(cp.spec#>>'{product,name}', cp.title) END AS titel FROM club_products cp JOIN designs d ON d.id = cp.design_id WHERE d.company_id = $1
       UNION ALL SELECT coalesce(sku, artikel_text), coalesce(artikel_namn, titel) FROM salj_rader WHERE company_id = $1 AND ${RAKNAS}
     ) x WHERE $2 = '' OR position($2 in lower(sku)) > 0 OR position($2 in lower(titel)) > 0 GROUP BY sku ORDER BY 2, 1 LIMIT ${Math.floor(limit)}`,
    [bolag, s],
  );
  return rader.map((r) => ({ id: r.sku, namn: r.titel }));
}

export async function artikelnamn(bolag: string, sku: string): Promise<string> {
  const [r] = await query<{ titel: string | null }>(
    `SELECT coalesce(
       (SELECT CASE WHEN cp.kind = 'halsduk' THEN 'Stickad klubbhalsduk' ELSE coalesce(cp.spec#>>'{product,name}', cp.title) END FROM club_products cp JOIN designs d ON d.id = cp.design_id WHERE d.company_id = $1 AND cp.sku = $2 LIMIT 1),
       (SELECT coalesce(artikel_namn, titel) FROM salj_rader WHERE company_id = $1 AND ${RAKNAS} AND coalesce(sku, artikel_text) = $2 LIMIT 1)) AS titel`,
    [bolag, sku],
  );
  return r?.titel || sku;
}
