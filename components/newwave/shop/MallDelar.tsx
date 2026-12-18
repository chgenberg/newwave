import Link from "next/link";
import { CountUp } from "@/components/newwave/motion/Motion";

/**
 * Små delar i mallen (globals.css) som återförsäljarens och New Waves dashboarder delar: pilen på en rad, nyckeltalen
 * och dagen i den lilla raden.
 */

/** Pilen i den runda knappen längst till höger på en rad man kan klicka på. */
export const Pil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Den runda pilen, för en rad som redan är en länk. */
export const RundPil = () => (
  <span className="m-rund" aria-hidden>
    <Pil />
  </span>
);

/** Dagen i den lilla raden, t.ex. "fredag 18 december". */
export const idag = () => new Intl.DateTimeFormat("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Stockholm" }).format(new Date());

/** Ett belopp med "kr" i mindre stil efter talet. */
export function Kronor({ text }: { text: string }) {
  const [tal, enhet] = text.endsWith(" kr") ? [text.slice(0, -3), "kr"] : [text, ""];
  return (
    <>
      <CountUp value={tal} />
      {enhet ? <span className="ml-1.5 text-[0.42em] font-bold tracking-normal opacity-60">{enhet}</span> : null}
    </>
  );
}

/** Ett nyckeltal: etiketten med strecket och talet. `stor` ger det mörka kortet med den stora siffran. */
export function Nyckeltal({ oga, varde, under, href, stor, className = "" }: { oga: string; varde: string; under?: React.ReactNode; href?: string; stor?: boolean; className?: string }) {
  const innehall = (
    <>
      <p className={stor ? "m-oga before:bg-[var(--club-accent,var(--m-accent))]" : "m-oga"}>{oga}</p>
      <div className="min-w-0">
        <div className={`${stor ? "m-varde" : "m-tal text-[26px] sm:text-[34px]"} truncate`}>
          <Kronor text={varde} />
        </div>
        {under ? <div className="mt-2.5">{under}</div> : null}
      </div>
    </>
  );
  const cls = `${stor ? "m-stor" : "m-kort"} flex min-w-0 flex-col justify-between ${stor ? "gap-10 p-7" : "gap-6 p-[22px]"} ${className}`;
  return href ? (
    <Link href={href} className={`${cls} m-kort-lyft`}>
      {innehall}
    </Link>
  ) : (
    <div className={cls}>{innehall}</div>
  );
}
