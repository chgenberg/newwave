import { query } from "@/lib/poc/db";

/**
 * Hur färska och hela de inlästa siffrorna är (krav U2 13.6): när något senast lästes in, hur många rader som gäller
 * och hur stor del av dem som har en klubb och en artikel i Next Wave. En rad som någon valt att hoppa över eller
 * behålla under sitt eget namn är avgjord och räknas som ihopparad. Avbrutna rader räknas aldrig, och är inte med.
 */
export type Datastatus = { senast: string | null; rader: number; parade: number; utanKlubb: number; utanArtikel: number };

/** En rad som inte ska räknas (frakt, eller en klubb som valts bort) är avgjord i båda delarna. */
const EGEN = "EXISTS (SELECT 1 FROM salj_par p WHERE p.company_id = s.company_id AND p.typ = 'artikel' AND p.nyckel = s.artikel_nyckel AND p.val = 'egen')";

export async function datastatus(bolag: string): Promise<Datastatus> {
  const [[r], [i]] = await Promise.all([
    query<{ rader: number; parade: number; utan_klubb: number; utan_artikel: number }>(
      `SELECT count(*)::int AS rader, (count(*) FILTER (WHERE klubb AND artikel))::int AS parade, (count(*) FILTER (WHERE NOT klubb))::int AS utan_klubb, (count(*) FILTER (WHERE NOT artikel))::int AS utan_artikel
       FROM (SELECT s.club_id IS NOT NULL OR s.hoppad AS klubb, s.sku IS NOT NULL OR s.hoppad OR ${EGEN} AS artikel FROM salj_rader s WHERE s.company_id = $1 AND s.aktiv AND NOT s.avbruten) x`,
      [bolag],
    ),
    query<{ senast: Date | null }>("SELECT max(updated_at) AS senast FROM salj_inlasningar WHERE company_id = $1 AND angrad_at IS NULL", [bolag]),
  ]);
  return { senast: i?.senast ? new Date(i.senast).toISOString() : null, rader: r.rader, parade: r.parade, utanKlubb: r.utan_klubb, utanArtikel: r.utan_artikel };
}

export const andelIhopparat = (s: Pick<Datastatus, "rader" | "parade">) => (s.rader ? Math.floor((s.parade / s.rader) * 100) : 0);
