import { fmtN } from "@/components/newwave/craft/parts";
import { Tal } from "@/components/newwave/craft/mall";
import { fmtWhen } from "@/components/poc/craft/orderParts";

/**
 * Delarna på Crafts integrationssida, i mallens form: rubriker, nyckeltal, märken och tider. Samma färger som
 * ordervyn. Används också av New Waves Merch API-panel (components/nwg/MerchPanel.tsx).
 */

export type Tone = "grå" | "blå" | "gul" | "grön" | "röd";

const TONE: Record<Tone, string> = { grå: "m-gra", blå: "m-bla", gul: "m-gul", grön: "m-gron", röd: "m-rod" };

export function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={`m-marke ${TONE[tone]}`}>{children}</span>;
}

/** En del av sidan: rubriken och något till höger om den (en knapp), och innehållet under. */
export function Section({ title, aside, children, className = "" }: { title: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`mt-4 grid min-w-0 content-start gap-[14px] ${className}`}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="m-rubrik2">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const TAL_FARG: Partial<Record<Tone, string>> = { röd: "text-[var(--m-danger)]", gul: "text-[var(--m-gul)]" };

export function Stats({ items }: { items: { label: string; value: string | number; tone?: Tone; hint?: string }[] }) {
  return (
    <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
      {items.map((s, i) => (
        <Tal key={s.label} oga={s.label} under={s.hint} i={i}>
          <span className={`tabular-nums ${s.tone ? (TAL_FARG[s.tone] ?? "") : ""}`}>{typeof s.value === "number" ? fmtN(s.value) : s.value}</span>
        </Tal>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="m-kort m-dam px-6 py-5">{children}</p>;
}

export function Failed({ what }: { what: string }) {
  return (
    <p role="alert" className="m-fel">
      {what} gick inte att läsa just nu.
    </p>
  );
}

/** "26 nov. 14:05", eller "aldrig". */
export const when = (iso?: string) => (iso ? fmtWhen(iso) : "aldrig");

/** "för 3 min sedan", "om 5 min". */
export function relative(iso: string, now = Date.now()) {
  const s = Math.round((new Date(iso).getTime() - now) / 1000);
  const a = Math.abs(s);
  const t = a < 60 ? `${a} s` : a < 3600 ? `${Math.round(a / 60)} min` : a < 86_400 ? `${Math.round(a / 3600)} h` : `${Math.round(a / 86_400)} d`;
  return s >= 0 ? `om ${t}` : `för ${t} sedan`;
}
