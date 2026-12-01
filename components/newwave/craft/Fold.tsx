"use client";

import { useId, useState } from "react";
import { Info } from "@/components/poc/craft/Info";

export function Chevron({ open, className = "h-3.5 w-3.5" }: { open: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={`${className} shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}>
      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ROW = "flex w-full min-w-0 items-center gap-3 rounded-[var(--nw-radius)] px-4 py-4 text-left transition-colors hover:bg-[var(--nw-soft)]/60 sm:px-5";
const TITLE = "text-[15px] font-semibold text-[var(--nw-ink)]";

/**
 * En rad med rubrik och sammanfattning som fälls ut under sig. `info` är en förklaring bakom ett frågetecken vid
 * rubriken, som går att läsa också när raden är hopfälld.
 */
export function Fold({ title, summary, info, children, defaultOpen = false }: { title: string; summary?: React.ReactNode; info?: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  /** Utfälld och färdigrörd: då klipps innehållet inte längre, så att en förklaringsruta i det får sticka ut under raden. */
  const [settled, setSettled] = useState(defaultOpen);
  const id = useId();
  const toggle = () => {
    setSettled(false);
    setOpen((o) => !o);
  };
  const end = (
    <>
      {summary ? <span className="shrink-0 text-[13px] text-[var(--nw-muted)]">{summary}</span> : null}
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--nw-soft)] text-[var(--nw-muted)]">
        <Chevron open={open} />
      </span>
    </>
  );
  return (
    <section className="rounded-[var(--nw-radius)] border border-[var(--nw-line)] bg-white">
      {info ? (
        // Frågetecknet är en egen knapp och får inte ligga i radens knapp: den står bredvid, och radens knapp täcker hela raden med sin ::after.
        <div className={`relative ${ROW}`}>
          <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle} className={`min-w-0 text-left after:absolute after:inset-0 after:rounded-[var(--nw-radius)] ${TITLE}`}>
            <span className="block truncate">{title}</span>
          </button>
          <Info label={`Om ${title.toLowerCase()}`}>{info}</Info>
          <span className="flex-1" />
          {end}
        </div>
      ) : (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle} className={ROW}>
          <span className={`min-w-0 flex-1 truncate ${TITLE}`}>{title}</span>
          {end}
        </button>
      )}
      <div
        id={id}
        inert={!open}
        onTransitionEnd={(e) => e.target === e.currentTarget && setSettled(open)}
        className={`grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows] duration-300 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className={`min-h-0 ${settled ? "" : "overflow-clip"}`}>
          <div className="border-t border-[var(--nw-line)] px-4 pb-5 pt-4 sm:px-5">{children}</div>
        </div>
      </div>
    </section>
  );
}
