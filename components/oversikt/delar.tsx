import Link from "next/link";
import type { Steg } from "@/lib/oversikt/dashboard";
import { forandring } from "@/lib/oversikt/tal";
import { adress, type Filter, filterFraga } from "@/lib/oversikt/filter";
import type { Rapport } from "@/lib/oversikt/atkomst";

/** Småbitarna som Översiktens sidor delar: talen, förändringen, flikarna och pilen. */
export const OVERSIKT = "/newwave/craft/oversikt";
export const tal = (n: number) => n.toLocaleString("sv-SE");
export const kr = (n: number) => `${Math.round(n).toLocaleString("sv-SE")} kr`;
export const st = (n: number) => `${tal(n)} st`;
/** Beloppet, eller att priset saknas: 0 kr för något som sålts utan pris vore fel. */
export const belopp = (t: { forsaljning: number | null; utanPris: number }) => (t.forsaljning === null ? "" : !t.forsaljning && t.utanPris ? "Utan pris" : kr(t.forsaljning));
export const dag = (iso: string, ar = false) => new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", ...(ar ? { year: "numeric" } : {}), timeZone: "Europe/Stockholm" });

/** Dagen, veckan eller månaden som en punkt i ett diagram gäller. */
export const dagNamn = (iso: string, steg: Steg) =>
  steg === "manad"
    ? new Date(iso).toLocaleDateString("sv-SE", { month: "short", year: "numeric", timeZone: "Europe/Stockholm" })
    : `${steg === "vecka" ? "V. från " : ""}${new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" })}`;

export const Pil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Förändringen mot perioden innan. `kort` är bara procenten, för listor. */
export function Andring({ nu, fore, mork, kort, mot = "perioden innan" }: { nu: number | null; fore: number | null; mork?: boolean; kort?: boolean; mot?: string }) {
  const a = forandring(nu, fore);
  if (a === null) return null;
  const procent = Math.round(a * 100);
  const upp = a >= 0;
  return (
    <span className={`m-marke ${!procent ? "m-gra" : upp ? "m-gron" : mork ? "" : "m-orange"}`} style={mork && (!upp || !procent) ? { background: "var(--m-stor-line)", color: "var(--m-stor-ink)" } : undefined}>
      {!procent ? "" : upp ? "+" : "−"}
      {Math.abs(procent).toLocaleString("sv-SE")} %{kort ? null : <span className={mork ? "" : "max-sm:hidden"}>&nbsp;mot {mot}</span>}
    </span>
  );
}

export const FLIKAR = ["oversikt", "klubbar", "artiklar", "mojligheter", "jamfor", "shoppar", "inlasning"] as const;
export type Flik = (typeof FLIKAR)[number];
const FLIK_NAMN: Record<Flik, string> = { oversikt: "Översikt", klubbar: "Klubbar", artiklar: "Artiklar", mojligheter: "Möjligheter", jamfor: "Jämför", shoppar: "Shoppar", inlasning: "Inläst data" };
export const flikens = (f: Flik) => (f === "oversikt" ? OVERSIKT : `${OVERSIKT}/${f}`);

/** Översiktens sidor. Filtret följer med mellan dem; inläsningen är administratörens och har inget. */
export function Flikar({ aktiv, filter, rapport }: { aktiv?: Flik; filter: Filter; rapport: Pick<Rapport, "vem" | "eget"> }) {
  const admin = rapport.vem.behorigheter.includes("anvandare") && rapport.eget;
  return (
    <nav className="m-filter justify-self-start" aria-label="Översiktens sidor">
      {FLIKAR.filter((f) => f !== "inlasning" || admin || aktiv === f).map((f) => (
        <Link key={f} href={f === "inlasning" ? flikens(f) : adress(flikens(f), filterFraga(filter))} aria-current={aktiv === f ? "page" : undefined}>
          {FLIK_NAMN[f]}
        </Link>
      ))}
    </nav>
  );
}

/** Ett nyckeltal i ett litet kort. `under` är det som hör till talet, till exempel hur många som väntar. */
export function Talkort({ namn, varde, nu, fore, mot, under, i = 0 }: { namn: string; varde: string; nu?: number | null; fore?: number | null; mot?: string; under?: React.ReactNode; i?: number }) {
  return (
    <div className="m-kort m-upp grid content-start gap-3 p-5" style={{ "--i": i } as React.CSSProperties}>
      <p className="m-oga">{namn}</p>
      <p className="m-tal">{varde}</p>
      {nu !== undefined && fore !== undefined ? <Andring nu={nu} fore={fore} mot={mot} /> : null}
      {under}
    </div>
  );
}
