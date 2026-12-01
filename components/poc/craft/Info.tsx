"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * Ett litet frågetecken som öppnar en förklaring. Sidan visar bara det som behövs för att göra steget; varför och hur
 * ligger här. Rutan stängs med ett klick utanför eller med Escape, och håller sig inom skärmen och inom den ruta på
 * sidan som annars skulle klippa den (dashboardens kort, en låda eller en dialog).
 */
export function Info({ children, label = "Förklaring", className = "" }: { children: React.ReactNode; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  /** Hur långt rutan flyttas i sidled för att inte sticka ut, och om den öppnas uppåt i stället för nedåt. */
  const [shift, setShift] = useState(0);
  const [up, setUp] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    // Escape stänger bara rutan: lyssnaren går först och stoppar tangenten, så att en låda eller dialog som rutan
    // ligger i inte stängs samtidigt.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.stopImmediatePropagation();
      setOpen(false);
    };
    document.addEventListener("pointerdown", out);
    window.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", out);
      window.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!open && ref.current) {
      // Gränserna är fönstret, eller närmaste förälder som klipper sitt innehåll (dashboardens kort har `overflow-clip`).
      let [min, max, bottom] = [0, window.innerWidth, window.innerHeight];
      for (let el = ref.current.parentElement; el && el !== document.body; el = el.parentElement) {
        const s = getComputedStyle(el);
        if (s.overflowX === "visible" && s.overflowY === "visible") continue;
        const r = el.getBoundingClientRect();
        if (s.overflowX !== "visible") [min, max] = [Math.max(min, r.left), Math.min(max, r.right)];
        if (s.overflowY !== "visible" && s.overflowY !== "auto" && s.overflowY !== "scroll") bottom = Math.min(bottom, r.bottom);
      }
      // Rutan är högst 300 px bred och börjar vid frågetecknet: flytta den i sidled om den annars går utanför.
      const at = ref.current.getBoundingClientRect();
      const width = Math.min(300, window.innerWidth - 32);
      setShift(Math.min(0, max - 12 - (at.left + width)) + Math.max(0, min + 12 - at.left));
      // Finns det inte plats under frågetecknet (långt ner på sidan) öppnas rutan uppåt.
      setUp(bottom - at.bottom < 200 && at.top > 240);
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
          className={`nw-fade absolute z-30 block w-[min(300px,calc(100vw-32px))] ${up ? "bottom-[calc(100%+8px)]" : "top-[calc(100%+8px)]"} rounded-2xl border border-[var(--nw-line)] bg-white p-3.5 text-left text-[13px] font-normal normal-case leading-snug tracking-normal text-[var(--nw-ink)] shadow-[0_18px_40px_-14px_rgba(17,17,17,0.35)] [text-wrap:pretty]`}
        >
          {children}
        </span>
      ) : null}
    </span>
  );
}
