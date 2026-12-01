"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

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
 * `note` är det som är valt i steget ("2 plagg"), `done` att steget är klart, `locked` att det inte går att öppna än,
 * `href` en länk i stället för en knapp (när steget ligger på en annan sida).
 */
export type Steg = { id: string; title: string; note?: string; done?: boolean; locked?: boolean; href?: string };

export function Stegrad({ steg, aktivt, onValj, className = "" }: { steg: Steg[]; aktivt: string; onValj?: (id: string) => void; className?: string }) {
  const rad = useRef<HTMLElement>(null);
  // På smala skärmar får inte alla flikar plats: det aktiva steget rullas fram, utan att sidan flyttar sig.
  useEffect(() => {
    const nav = rad.current;
    const flik = nav?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!nav || !flik) return;
    const mitt = flik.offsetLeft + flik.offsetWidth / 2 - nav.clientWidth / 2;
    nav.scrollTo({ left: Math.max(0, mitt), behavior: "smooth" });
  }, [aktivt]);
  return (
    <nav ref={rad} aria-label="Stegen" className={`relative -mx-1 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}>
      <ol className="flex min-w-max gap-1 rounded-[20px] bg-[var(--nw-soft)] p-1">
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
              <span className="min-w-0 text-left">
                <span className={`block text-[13.5px] font-medium leading-tight ${on ? "text-[var(--nw-ink)]" : s.locked ? "text-[#a3a39d]" : "text-[var(--nw-ink)]"}`}>{s.title}</span>
                {s.note ? <span className="block max-w-[130px] truncate text-[11.5px] leading-tight text-[var(--nw-muted)]">{s.note}</span> : null}
              </span>
            </>
          );
          const cls = `flex h-12 items-center gap-2.5 rounded-2xl px-3 transition-colors ${on ? "bg-white shadow-sm" : s.locked ? "" : "hover:bg-white/60"}`;
          return (
            <li key={s.id}>
              {s.href && !s.locked ? (
                <Link href={s.href} aria-current={on ? "step" : undefined} className={cls}>
                  {inner}
                </Link>
              ) : (
                <button type="button" disabled={s.locked || !onValj} onClick={() => onValj?.(s.id)} aria-current={on ? "step" : undefined} className={`${cls} disabled:cursor-default`}>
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
