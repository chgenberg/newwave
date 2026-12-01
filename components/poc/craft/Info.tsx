"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * Ett litet frågetecken som öppnar en förklaring. Sidan visar bara det som behövs för att göra steget; varför och hur
 * ligger här. Rutan stängs med ett klick utanför eller med Escape, och håller sig inom skärmen.
 */
export function Info({ children, label = "Förklaring", className = "" }: { children: React.ReactNode; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  /** Hur långt rutan flyttas i sidled för att inte sticka ut utanför skärmen. */
  const [shift, setShift] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!open && ref.current) {
      // Rutan är högst 300 px bred och börjar vid frågetecknet: flytta den åt vänster om den annars går utanför.
      const left = ref.current.getBoundingClientRect().left;
      const width = Math.min(300, window.innerWidth - 32);
      setShift(Math.min(0, window.innerWidth - 16 - (left + width)) + Math.max(0, 16 - left));
    }
    setOpen((v) => !v);
  };

  return (
    <span ref={ref} className={`relative inline-flex align-middle ${className}`}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={toggle}
        className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border text-[11px] font-semibold normal-case leading-none tracking-normal transition-colors ${
          open ? "border-[var(--nw-ink)] bg-[var(--nw-ink)] text-white" : "border-[#c9c9c4] text-[var(--nw-muted)] hover:border-[var(--nw-ink)] hover:text-[var(--nw-ink)]"
        }`}
      >
        ?
      </button>
      {open ? (
        <span
          id={id}
          role="note"
          style={{ left: shift }}
          className="nw-fade absolute top-[calc(100%+8px)] z-30 block w-[min(300px,calc(100vw-32px))] rounded-2xl border border-[var(--nw-line)] bg-white p-3.5 text-left text-[13px] font-normal normal-case leading-snug tracking-normal text-[var(--nw-ink)] shadow-[0_18px_40px_-14px_rgba(17,17,17,0.35)] [text-wrap:pretty]"
        >
          {children}
        </span>
      ) : null}
    </span>
  );
}
