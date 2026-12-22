import { query } from "@/lib/poc/db";

/**
 * Lagens namn och nummer i beställningarna är personuppgifter, ofta barns. De tas bort när tryckfilerna inte behövs
 * längre: samma tid som kundernas uppgifter (lib/poc/privacy.ts), räknad från att ordern levererats eller avbrutits. En
 * order som aldrig blev klar rensas efter dubbelt så lång tid. Ordern, storlekarna, antalen och beloppen finns kvar.
 */

const KLARA = ["levererad", "avbruten"];
const URVAL = `FROM b2b_orders o WHERE l.order_id = o.id AND l.personlig IS NOT NULL AND ($3::text IS NULL OR o.company_id = $3)
  AND ((o.status = ANY($1::text[]) AND o.updated_at < now() - make_interval(months => $2::int)) OR o.updated_at < now() - make_interval(months => $2::int * 2))`;

/** Tar bort namnen vars tid har gått ut, eller räknar dem med `torr`. Ger antalet orderrader. */
export async function gallraLagnamn(manader: number, bolag: string | null, torr = false): Promise<number> {
  const p = [KLARA, manader, bolag];
  if (torr) {
    const [r] = await query<{ n: number }>(`SELECT count(*)::int AS n FROM b2b_order_lines l WHERE EXISTS (SELECT 1 ${URVAL})`, p);
    return r.n;
  }
  const rader = await query(`UPDATE b2b_order_lines l SET personlig = NULL ${URVAL} RETURNING l.id`, p);
  if (rader.length) console.info(`b2b/gallring: namn och nummer borttagna ur ${rader.length} orderrader (${manader} månader)`);
  return rader.length;
}
