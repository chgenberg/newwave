import { query, tx } from "@/lib/poc/db";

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

const HAR_ORD = "(r.kommentar <> '' OR EXISTS (SELECT 1 FROM jsonb_array_elements(r.varor) v WHERE coalesce(v->>'kommentar', '') <> ''))";

/**
 * Det kunden själv skrev i svaret på ett förslag (lib/forslag/svar.ts) tas bort efter samma tid. Att kunden gillade
 * eller ville ändra står kvar. Nya kunder som inget förslag gäller längre tas bort med sitt märke. Ger antalet svar och kunder.
 */
export async function gallraForslag(manader: number, bolag: string | null, torr = false): Promise<number> {
  const p = [manader, bolag];
  const svar = `r.created_at < now() - make_interval(months => $1::int) AND ($2::text IS NULL OR r.company_id = $2) AND ${HAR_ORD}`;
  const kunder = "k.created_at < now() - make_interval(months => $1::int) AND ($2::text IS NULL OR k.company_id = $2) AND NOT EXISTS (SELECT 1 FROM proposals f WHERE f.customer_id = k.id)";
  if (torr) {
    const [r] = await query<{ n: number }>(`SELECT ((SELECT count(*) FROM proposal_replies r WHERE ${svar}) + (SELECT count(*) FROM proposal_customers k WHERE ${kunder}))::int AS n`, p);
    return r.n;
  }
  const a = await query(`UPDATE proposal_replies r SET kommentar = '', varor = (SELECT coalesce(jsonb_agg(v || '{"kommentar":""}'::jsonb), '[]'::jsonb) FROM jsonb_array_elements(r.varor) v) WHERE ${svar} RETURNING r.id`, p);
  const b = await tx(async (db) => {
    const bort = await query<{ id: string }>(`DELETE FROM proposal_customers k WHERE ${kunder} RETURNING k.id`, p, db);
    if (bort.length) await query("DELETE FROM club_marks WHERE club_id = ANY($1)", [bort.map((x) => x.id)], db);
    return bort;
  });
  if (a.length + b.length) console.info(`b2b/gallring: ${a.length} kundsvar och ${b.length} nya kunder (${manader} månader)`);
  return a.length + b.length;
}
