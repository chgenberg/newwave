import { type Db, query } from "@/lib/poc/db";

/**
 * Vart ett bolag publicerar (New Waves krav 10.2): klubbarnas shoppar, New Wave och mejlen till klubbarna. Utan
 * inställning är allt på. En avstängd kanal stoppar nytt; det som redan är publicerat står kvar och går att ta bort.
 * Vem som får publicera är en rättighet per person (lib/konto/roller.ts); det här gäller hela bolaget.
 */
export const KANALER = ["shoppar", "newwave", "mejl"] as const;
export type Kanal = (typeof KANALER)[number];
export const isKanal = (k: unknown): k is Kanal => KANALER.includes(k as Kanal);

export const KANAL_NAMN: Record<Kanal, string> = { shoppar: "Klubbarnas shoppar", newwave: "New Wave", mejl: "Mejl till klubbarna" };
/** Beskedet när bolaget har stängt av kanalen. */
export const KANAL_AV: Record<Kanal, string> = {
  shoppar: "Bolaget publicerar inte till shopparna. En administratör slår på det.",
  newwave: "Bolaget skickar inget till New Wave. En administratör slår på det.",
  mejl: "Bolaget mejlar inte klubbarna. En administratör slår på det.",
};

/** Kanalerna som är på för bolaget. */
export async function kanalerPa(companyId: string, db?: Db): Promise<Record<Kanal, boolean>> {
  const av = new Set((await query<{ kanal: string }>("SELECT kanal FROM bolag_publicering WHERE company_id = $1 AND NOT pa", [companyId], db)).map((r) => r.kanal));
  return { shoppar: !av.has("shoppar"), newwave: !av.has("newwave"), mejl: !av.has("mejl") };
}

export const kanalPa = async (companyId: string, kanal: Kanal, db?: Db) => (await kanalerPa(companyId, db))[kanal];

export async function sattKanal(companyId: string, kanal: Kanal, pa: boolean, av: string, db?: Db) {
  await query(
    `INSERT INTO bolag_publicering (company_id, kanal, pa, satt_av) VALUES ($1, $2, $3, $4)
     ON CONFLICT (company_id, kanal) DO UPDATE SET pa = EXCLUDED.pa, satt_av = EXCLUDED.satt_av, satt_at = now()`,
    [companyId, kanal, pa, av],
    db,
  );
  // Det som väntar på att skickas till New Wave släpps, så att inget går iväg efter att bolaget har stängt av det.
  // Tabellen skapas först när något förbereds (lib/nwg/stil.ts).
  if (kanal === "newwave" && !pa && (await query<{ t: string | null }>("SELECT to_regclass('nwg_styles')::text AS t", [], db))[0]?.t)
    await query(
      `UPDATE nwg_styles SET begard = NULL, nasta_at = NULL, last_till = NULL, forsok = 0
       WHERE begard IN ('kontroll', 'uppladdning', 'pa') AND design_id IN (SELECT id FROM designs WHERE company_id = $1)`,
      [companyId],
      db,
    );
}
