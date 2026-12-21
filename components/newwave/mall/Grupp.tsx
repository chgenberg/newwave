"use client";

import { useId } from "react";

/** Ett kort med en rubrik som öppnar och stänger listan under (en kollektion i en lång produktlista). */
export function GruppKort({ namn, antal, slut, oppen, onVaxla, children }: { namn: string; antal: string; slut?: React.ReactNode; oppen: boolean; onVaxla: () => void; children: React.ReactNode }) {
  const id = useId();
  return (
    <section className="m-kort m-lista">
      <div className="flex items-center gap-3 pr-4 sm:pr-5">
        <button type="button" onClick={onVaxla} aria-expanded={oppen} aria-controls={id} className="flex min-h-[62px] min-w-0 flex-1 items-center gap-3 pl-6 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--m-ink)]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`h-4 w-4 shrink-0 text-[var(--m-muted)] transition-transform ${oppen ? "rotate-90" : ""}`}>
            <path d="m9 6 6 6-6 6" />
          </svg>
          <span className="m-rubrik2 min-w-0 truncate">{namn}</span>
          <span className="m-dam shrink-0">{antal}</span>
        </button>
        {slut}
      </div>
      <div id={id} hidden={!oppen}>
        {oppen ? children : null}
      </div>
    </section>
  );
}
