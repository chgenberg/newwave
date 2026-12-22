import type { Period } from "@/lib/forsaljning/rader";
import { svenskDag, svenskMidnatt } from "./datum";

/**
 * Översiktens perioder: de senaste dagarna till och med i dag, året hittills, eller egna datum. Dagarna räknas i svensk
 * tid, och båda datumen i en egen period är med.
 */
export const PERIODER = ["7", "30", "90", "ar"] as const;
export type PeriodVal = (typeof PERIODER)[number];
export const PERIOD_NAMN: Record<PeriodVal, string> = { "7": "7 dagar", "30": "30 dagar", "90": "90 dagar", ar: "I år" };
export const isPeriodVal = (v: unknown): v is PeriodVal => PERIODER.includes(v as PeriodVal);

/** Midnatt dagen efter. */
const dagenEfter = (dag: string) => svenskMidnatt(svenskDag(new Date(svenskMidnatt(dag).getTime() + 36 * 3_600_000)));

export function period(val: PeriodVal, nu = new Date()): Period {
  const idag = svenskDag(nu);
  const till = dagenEfter(idag);
  if (val === "ar") return { fran: svenskMidnatt(`${idag.slice(0, 4)}-01-01`), till };
  const dagar = Number(val);
  return { fran: svenskMidnatt(svenskDag(new Date(till.getTime() - dagar * 86_400_000 + 12 * 3_600_000))), till };
}

/** En dag som finns, ÅÅÅÅ-MM-DD, från år 2000. */
export function giltigDag(v: unknown): v is string {
  if (typeof v !== "string" || !/^20\d\d-\d\d-\d\d$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Perioden mellan två datum, båda med. Står de i fel ordning byts de. */
export function egenPeriod(a: string, b: string): Period {
  const [fran, till] = a <= b ? [a, b] : [b, a];
  return { fran: svenskMidnatt(fran), till: dagenEfter(till) };
}

/** Samma datum året innan. 29 februari blir 28. */
export function sammaPeriodIfjol(p: Period): Period {
  const ifjol = (d: Date) => {
    const dag = svenskDag(d);
    const bak = `${Number(dag.slice(0, 4)) - 1}${dag.slice(4)}`;
    return svenskMidnatt(bak.endsWith("-02-29") ? `${bak.slice(0, 4)}-02-28` : bak);
  };
  return { fran: ifjol(p.fran), till: ifjol(p.till) };
}

const dagText = (d: Date, ar: boolean) => d.toLocaleDateString("sv-SE", { day: "numeric", month: "short", ...(ar ? { year: "numeric" } : {}), timeZone: "Europe/Stockholm" });

/** "1 nov – 30 nov 2026": perioden med sin sista dag. */
export function periodText(p: Period): string {
  const sista = new Date(p.till.getTime() - 1);
  const [a, b] = [svenskDag(p.fran), svenskDag(sista)];
  if (a === b) return dagText(sista, true);
  return `${dagText(p.fran, a.slice(0, 4) !== b.slice(0, 4))} – ${dagText(sista, true)}`;
}
