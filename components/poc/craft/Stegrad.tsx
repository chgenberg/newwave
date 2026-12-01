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

/**
 * Raden fyller hela bredden med lika breda flikar: första steget längst till vänster, sista längst till höger och
 * samma avstånd mellan dem. På smala skärmar visas bara siffrorna – stegets namn står i rubriken under raden.
 */
export function Stegrad({ steg, aktivt, onValj, className = "" }: { steg: Steg[]; aktivt: string; onValj?: (id: string) => void; className?: string }) {
  return (
    <nav aria-label="Stegen" className={className}>
      <ol className="grid gap-1 rounded-[20px] bg-[var(--nw-soft)] p-1" style={{ gridTemplateColumns: `repeat(${steg.length}, minmax(0, 1fr))` }}>
        {steg.map((s, i) => {
          const on = s.id === aktivt;
          const inner = (
            <>
              <span
                aria-hidden
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-semibold tabular-nums ${
                  on ? "bg-[var(--nw-ink)] text-white" : s.done ? "bg-white text-[var(--nw-ink)] ring-1 ring-[var(--nw-ink)]" : "bg-white text-[var(--nw-muted)] ring-1 ring-[var(--nw-line)]"
                }`}
              >
                {s.done && !on ? (
                  <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                    <path d="m2.5 6.2 2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  i + 1
                )}
              </span>
              <span className={`hidden min-w-0 max-w-full truncate text-[12px] font-medium leading-tight sm:block xl:text-[13.5px] ${s.locked && !on ? "text-[#a3a39d]" : "text-[var(--nw-ink)]"}`}>{s.title}</span>
              <span className="sr-only sm:hidden">{s.title}</span>
            </>
          );
          const cls = `flex h-11 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 transition-colors sm:h-[58px] xl:h-12 xl:flex-row xl:gap-2.5 ${on ? "bg-white shadow-sm" : s.locked ? "" : "hover:bg-white/60"}`;
          const tip = s.note ? `${s.title} – ${s.note}` : s.title;
          return (
            <li key={s.id} className="min-w-0">
              {s.href && !s.locked ? (
                <Link href={s.href} aria-current={on ? "step" : undefined} title={tip} className={cls}>
                  {inner}
                </Link>
              ) : (
                <button type="button" disabled={s.locked || !onValj} onClick={() => onValj?.(s.id)} aria-current={on ? "step" : undefined} title={tip} className={`${cls} disabled:cursor-default`}>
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
