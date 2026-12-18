"use client";

import Link from "next/link";

/**
 * Klubbkollektionens steg som flikar: ett steg syns åt gången, i den ordning Craft gör dem. De fem första ligger i
 * klubbkollektionens sida; det sjätte – sociala medier – är sidan som öppnas när kollektionen är godkänd.
 */
export const KOLLEKTION_STEG = [
  { id: "design", title: "Design" },
  { id: "produkter", title: "Produkter" },
  { id: "klubbar", title: "Klubbar" },
  { id: "texter", title: "Texter" },
  { id: "forhandsvisning", title: "Förhandsvisning" },
  { id: "sociala-medier", title: "Sociala medier" },
] as const;
export type StegId = (typeof KOLLEKTION_STEG)[number]["id"];

/**
 * `done` att steget är klart, `locked` att det inte går att öppna än, `href` en länk i stället för en knapp (när steget
 * ligger på en annan sida). `note` är det som är valt i steget ("2 plagg"): det visas inte i raden, bara som tips när
 * pekaren hålls över fliken.
 */
export type Steg = { id: string; title: string; note?: string; done?: boolean; locked?: boolean; href?: string };

/** Bocken i ett klart steg. */
const Bock = () => (
  <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden>
    <path d="m2.5 6.2 2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * Stegen som mallens filter (`m-filter`): en grupp piller där steget man står på är ifyllt. På smala skärmar visas
 * bara siffrorna, utom för steget man står på.
 */
export function Stegrad({ steg, aktivt, onValj, className = "" }: { steg: Steg[]; aktivt: string; onValj?: (id: string) => void; className?: string }) {
  return (
    <nav aria-label="Stegen" className={`min-w-0 ${className}`}>
      <ol className="m-filter max-w-full flex-nowrap overflow-x-auto [scrollbar-width:none]">
        {steg.map((s, i) => {
          const on = s.id === aktivt;
          const inner = (
            <>
              <span
                aria-hidden
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold tabular-nums ${
                  on ? "bg-[var(--m-on-ink)] text-[var(--m-ink)]" : s.done ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "shadow-[inset_0_0_0_1px_var(--m-line-2)]"
                }`}
              >
                {s.done && !on ? <Bock /> : i + 1}
              </span>
              <span className={on ? "whitespace-nowrap" : "hidden whitespace-nowrap md:inline"}>{s.title}</span>
              {on ? null : <span className="sr-only md:hidden">{s.title}</span>}
            </>
          );
          const cls = `shrink-0 max-md:px-2 ${on ? "!bg-[var(--m-ink)] !text-[var(--m-on-ink)] max-md:!px-3.5" : ""} ${s.locked && !on ? "opacity-45" : ""} disabled:cursor-default`;
          const tip = s.note ? `${s.title} – ${s.note}` : s.title;
          return (
            <li key={s.id} className="shrink-0">
              {s.href && !s.locked ? (
                <Link href={s.href} aria-current={on ? "step" : undefined} title={tip} className={cls}>
                  {inner}
                </Link>
              ) : (
                <button type="button" disabled={s.locked || !onValj} onClick={() => onValj?.(s.id)} aria-current={on ? "step" : undefined} title={tip} className={cls}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
