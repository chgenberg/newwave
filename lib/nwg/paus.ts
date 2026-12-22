import { query } from "@/lib/poc/db";

/**
 * Väntetiden som New Wave ber om (`Retry-After`). Den gäller alla våra anrop till samma värd, inte bara det som fick
 * svaret, och sparas i databasen, så att den håller också efter en omstart och för den andra serverprocessen. API:et
 * och bildvärden är olika värdar och har var sin väntetid.
 *
 * Går databasen inte att nå gäller den väntetid som processen minns: ett anrop ska inte stoppas av det.
 */

export type Mal = "api" | "bild";

/** Längre än ett dygn väntar vi aldrig på ett och samma besked: då är datumet i svaret troligen fel. */
const MAX_MS = 24 * 60 * 60 * 1000;
/** Så länge litar processen på det den nyss läste ur databasen. */
const LAS_OM_MS = 10_000;

const g = globalThis as unknown as { nwgPaus?: Record<Mal, { till: number; last: number }> };
const minne = () => (g.nwgPaus ??= { api: { till: 0, last: 0 }, bild: { till: 0, last: 0 } });
const nyckel = (mal: Mal) => `nwg-paus:${mal}`;

/** New Wave bad oss vänta: alla anrop till värden vilar så länge. En kortare väntetid ersätter aldrig en längre. */
export async function sattPaus(mal: Mal, ms: number): Promise<void> {
  if (!(ms > 0)) return;
  const till = Date.now() + Math.min(ms, MAX_MS);
  const m = minne()[mal];
  if (till <= m.till) return;
  m.till = till;
  await query(
    `INSERT INTO koppling_lage (nyckel, varde, andrad_av) VALUES ($1, jsonb_build_object('till', $2::bigint), 'New Wave')
     ON CONFLICT (nyckel) DO UPDATE SET varde = jsonb_build_object('till', GREATEST((koppling_lage.varde->>'till')::bigint, $2::bigint)), updated_at = now()`,
    [nyckel(mal), till],
  ).catch((e) => console.error("nwg/paus", e instanceof Error ? e.message : e));
}

/** Så många millisekunder ska anropen till värden vänta. 0 när inget hindrar. */
export async function pausKvar(mal: Mal): Promise<number> {
  const m = minne()[mal];
  if (Date.now() - m.last > LAS_OM_MS) {
    m.last = Date.now();
    try {
      const [r] = await query<{ till: string | null }>("SELECT varde->>'till' AS till FROM koppling_lage WHERE nyckel = $1", [nyckel(mal)]);
      m.till = Math.max(m.till, Number(r?.till ?? 0) || 0);
    } catch {
      // Processens eget minne får räcka.
    }
  }
  return Math.max(0, m.till - Date.now());
}

/** Klockslaget då väntetiden är ute ("14:20", med datum när det inte är i dag), eller null när inget hindrar. */
export async function pausTill(mal: Mal): Promise<string | null> {
  const kvar = await pausKvar(mal);
  if (kvar <= 0) return null;
  const [nu, till] = [new Date(), new Date(Date.now() + kvar)];
  const dag = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
  return till.toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit", ...(dag(nu) === dag(till) ? {} : { day: "numeric", month: "short" }) });
}

/** Glömmer processens minne, som efter en omstart. För testerna. */
export function glomPaus(): void {
  g.nwgPaus = undefined;
}
