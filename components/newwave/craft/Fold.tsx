"use client";

import { useId, useState } from "react";

export function Chevron({ open, className = "h-3.5 w-3.5" }: { open: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={`${className} shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}>
      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Ett kort (mallen) med rubrik och sammanfattning, som fälls ut under sig. */
export function Fold({ title, summary, children, defaultOpen = false }: { title: string; summary?: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  /** Utfälld och färdigrörd: då klipps innehållet inte längre, så att en ruta i det får sticka ut under kortet. */
  const [settled, setSettled] = useState(defaultOpen);
  const id = useId();
  const toggle = () => {
    setSettled(false);
    setOpen((o) => !o);
  };
  return (
    <section className="m-kort">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle} className="flex min-h-[66px] w-full min-w-0 items-center gap-3 rounded-[var(--m-r)] px-6 py-3 text-left">
        <span className="m-rubrik2 min-w-0 flex-1 truncate">{title}</span>
        {summary ? <span className="m-dam hidden shrink-0 sm:inline">{summary}</span> : null}
        <span className="m-rund">
          <Chevron open={open} />
        </span>
      </button>
      <div
        id={id}
        inert={!open}
        onTransitionEnd={(e) => e.target === e.currentTarget && setSettled(open)}
        className={`grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows] duration-300 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className={`min-h-0 ${settled ? "" : "overflow-clip"}`}>
          <div className="border-t border-[var(--m-line)] px-6 pb-6 pt-5">{children}</div>
        </div>
      </div>
    </section>
  );
}
