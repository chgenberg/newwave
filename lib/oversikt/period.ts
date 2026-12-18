import { type Period, svenskMidnatt } from "./dashboard";

/** Dashboardens perioder: de senaste dagarna till och med i dag, eller året hittills. Dagarna räknas i svensk tid. */
export const PERIODER = ["7", "30", "90", "ar"] as const;
export type PeriodVal = (typeof PERIODER)[number];
export const PERIOD_NAMN: Record<PeriodVal, string> = { "7": "7 dagar", "30": "30 dagar", "90": "90 dagar", ar: "I år" };
export const isPeriodVal = (v: unknown): v is PeriodVal => PERIODER.includes(v as PeriodVal);

const svenskDag = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export function period(val: PeriodVal, nu = new Date()): Period {
  const idag = svenskDag(nu);
  const imorgon = svenskDag(new Date(svenskMidnatt(idag).getTime() + 36 * 3_600_000));
  const till = svenskMidnatt(imorgon);
  if (val === "ar") return { fran: svenskMidnatt(`${idag.slice(0, 4)}-01-01`), till };
  const dagar = Number(val);
  const fran = svenskDag(new Date(till.getTime() - dagar * 86_400_000 + 12 * 3_600_000));
  return { fran: svenskMidnatt(fran), till };
}
