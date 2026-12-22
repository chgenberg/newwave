/**
 * Perioden ur en adress: `fran` och `till` som datum (2026-12-01) eller tid (2026-12-01T08:00:00Z). Ett datum är svensk
 * tid, och `till` som datum räknas med hela dagen. Ren funktion, så att sidan, nedladdningen och API:et läser lika.
 */

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const TID = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Midnatt i Sverige den dagen: sommartid eller vintertid. */
function midnatt(datum: string, dagar = 0): Date {
  const utc = new Date(`${datum}T00:00:00Z`);
  if (Number.isNaN(utc.getTime()) || utc.toISOString().slice(0, 10) !== datum) return new Date(NaN);
  utc.setUTCDate(utc.getUTCDate() + dagar);
  const timme = Number(new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", hourCycle: "h23" }).format(utc));
  return new Date(utc.getTime() - timme * 3_600_000);
}

function lasTid(v: string | null, slut: boolean): Date | null | undefined {
  if (!v) return null;
  const d = DATUM.test(v) ? midnatt(v, slut ? 1 : 0) : TID.test(v) ? new Date(v) : new Date(NaN);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** Perioden, eller felet som text. */
export function lasPeriod(q: URLSearchParams): { fran: Date | null; till: Date | null } | { fel: string } {
  const [fran, till] = [lasTid(q.get("fran"), false), lasTid(q.get("till"), true)];
  if (fran === undefined || till === undefined) return { fel: "Skriv fran och till som datum (2026-12-01) eller tid (2026-12-01T08:00:00Z)." };
  if (fran && till && fran >= till) return { fel: "Perioden slutar före den börjar." };
  return { fran, till };
}
