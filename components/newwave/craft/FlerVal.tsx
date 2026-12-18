"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Punkter } from "@/components/newwave/mall/Ruta";

export type Val = { label: string; onClick?: () => void; href?: string; fara?: boolean; ny?: boolean; ladda?: string };

/**
 * Fler val (mallen): den runda knappen med tre punkter och en liten lista under den. Här ligger det som behövs sällan
 * på en rad eller ett kort, som Redigera och Ta bort. Stängs med Esc, ett klick bredvid eller när ett val görs.
 */
export function FlerVal({ val, label = "Fler val", liten }: { val: Val[]; label?: string; liten?: boolean }) {
  const [oppen, setOppen] = useState(false);
  const id = useId();
  const ram = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!oppen) return;
    const bort = (e: PointerEvent) => !ram.current?.contains(e.target as Node) && setOppen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOppen(false);
    window.addEventListener("pointerdown", bort);
    window.addEventListener("keydown", esc);
    ram.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => {
      window.removeEventListener("pointerdown", bort);
      window.removeEventListener("keydown", esc);
    };
  }, [oppen]);
  const rad = "flex h-10 w-full items-center rounded-[10px] px-3 text-left text-[14px] font-semibold no-underline hover:bg-[var(--m-hov)] focus-visible:bg-[var(--m-hov)] focus-visible:outline-none";
  return (
    <div ref={ram} className="relative shrink-0">
      <button type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={oppen} aria-controls={id} onClick={() => setOppen((o) => !o)} className={`m-rund ${liten ? "h-8 w-8" : ""}`}>
        <Punkter />
      </button>
      {oppen ? (
        <div id={id} role="menu" className="m-upp absolute right-0 top-[calc(100%+6px)] z-40 grid min-w-[200px] gap-0.5 rounded-[var(--m-r-sm)] bg-[var(--m-surface)] p-1.5 shadow-[inset_0_0_0_1px_var(--m-line),0_24px_50px_-20px_var(--m-djup)]">
          {val.map((v) =>
            v.href ? (
              <a key={v.label} role="menuitem" href={v.href} download={v.ladda} target={v.ny ? "_blank" : undefined} rel={v.ny ? "noopener noreferrer" : undefined} onClick={() => setOppen(false)} className={`${rad} ${v.fara ? "text-[var(--m-danger)]" : "text-[var(--m-ink)]"}`}>
                {v.label}
              </a>
            ) : (
              <button
                key={v.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOppen(false);
                  v.onClick?.();
                }}
                className={`${rad} ${v.fara ? "text-[var(--m-danger)]" : "text-[var(--m-ink)]"}`}
              >
                {v.label}
              </button>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}
