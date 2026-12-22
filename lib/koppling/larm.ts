import { alert } from "@/lib/poc/hub/alert";
import { query } from "@/lib/poc/db";

/**
 * Larmen i appen: det som behöver en människa och annars bara skulle stå i en textfil eller i serverns logg, t.ex. en
 * produktionsfil som inte gick att bygga. Samma larm en gång till räknas upp i stället för att bli ett nytt, och ett
 * larm vars fel gått över stängs av sig självt. Larmet går också till kanalen i `ALERT_WEBHOOK_URL` när den är satt.
 *
 * Larmet får aldrig stoppa det som larmar: går det inte att spara står det i serverns logg.
 */

/** Den som arbetar i flödet kvitterar larmen; en läsare ser dem bara. */
export const LARM_RATT = ["design", "register", "godkanna", "publicera", "order", "anvandare"] as const;

export type Larm = { id: string; text: string; lank: string | null; antal: number; at: string };

/** `nyckel` skiljer larmen åt, t.ex. "fil:job-1:cp-2". Utan `companyId` hör larmet till hela plattformen. */
export async function larma(nyckel: string, text: string, o: { companyId?: string | null; lank?: string } = {}): Promise<void> {
  try {
    await query(
      `INSERT INTO larm (nyckel, company_id, text, lank) VALUES ($1, $2, $3, $4)
       ON CONFLICT (nyckel) WHERE klar_at IS NULL DO UPDATE SET text = EXCLUDED.text, lank = COALESCE(EXCLUDED.lank, larm.lank), antal = larm.antal + 1, senast_at = now()`,
      [nyckel.slice(0, 200), o.companyId ?? null, text.slice(0, 500), o.lank ?? null],
    );
  } catch (e) {
    console.error("koppling/larm", nyckel, e instanceof Error ? e.message : e);
  }
  await alert(nyckel, text);
}

/**
 * Felet har gått över: larmet stängs, om det fanns något. `over_at` sätts också på det som någon redan kvitterat, för
 * en kvittering säger bara att någon sett felet, inte att det är borta.
 */
export async function larmKlart(nyckel: string): Promise<void> {
  await query("UPDATE larm SET over_at = now(), klar_av = CASE WHEN klar_at IS NULL THEN 'plattformen' ELSE klar_av END, klar_at = COALESCE(klar_at, now()) WHERE nyckel = $1 AND over_at IS NULL", [nyckel.slice(0, 200)]).catch((e) => console.error("koppling/larm", nyckel, e instanceof Error ? e.message : e));
}

/** Bolagets öppna larm och plattformens egna, det senaste först. */
export async function oppnaLarm(bolag: string, limit = 20): Promise<{ larm: Larm[]; antal: number }> {
  const rader = await query<{ id: string; text: string; lank: string | null; antal: number; senast_at: Date; totalt: string }>(
    "SELECT id, text, lank, antal, senast_at, count(*) OVER () AS totalt FROM larm WHERE klar_at IS NULL AND (company_id IS NULL OR company_id = $1) ORDER BY senast_at DESC, id DESC LIMIT $2",
    [bolag, limit],
  );
  return { larm: rader.map((r) => ({ id: String(r.id), text: r.text, lank: r.lank, antal: r.antal, at: new Date(r.senast_at).toISOString() })), antal: Number(rader[0]?.totalt ?? 0) };
}

/** Någon har sett larmet och tar hand om det. Ger false när det inte finns i bolaget. */
export async function kvitteraLarm(id: string, bolag: string, vem: string): Promise<boolean> {
  if (!/^\d{1,18}$/.test(id)) return false;
  return (await query("UPDATE larm SET klar_at = now(), klar_av = $3 WHERE id = $1 AND klar_at IS NULL AND (company_id IS NULL OR company_id = $2) RETURNING id", [id, bolag, vem])).length > 0;
}
