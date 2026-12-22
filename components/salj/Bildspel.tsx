"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { delatTexter } from "@/lib/delat/texter";
import type { Sprak } from "@/lib/sprak";
import { Sidan } from "./Sidan";

/** Presentationen sida för sida i helskärm: piltangenterna, ett tryck i kanten eller ett svep. */
export function Bildspel({ sidor, sprak }: { sidor: string[]; sprak: Sprak }) {
  const t = delatTexter(sprak);
  const ruta = useRef<HTMLDialogElement>(null);
  const [i, setI] = useState(0);
  const [oppen, setOppen] = useState(false);
  const fran = useRef<{ x: number; y: number } | null>(null);
  const ga = useCallback((steg: number) => setI((n) => Math.min(sidor.length - 1, Math.max(0, n + steg))), [sidor.length]);
  const stang = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    ruta.current?.close();
    setOppen(false);
  }, []);
  useEffect(() => {
    if (!oppen) return;
    const tangent = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) ga(1);
      else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) ga(-1);
      else if (e.key === "Home") setI(0);
      else if (e.key === "End") setI(sidor.length - 1);
      else return;
      e.preventDefault();
    };
    // Den som lämnar helskärmen har lämnat bildspelet.
    const lamnad = () => {
      if (!document.fullscreenElement) stang();
    };
    addEventListener("keydown", tangent);
    document.addEventListener("fullscreenchange", lamnad);
    return () => {
      removeEventListener("keydown", tangent);
      document.removeEventListener("fullscreenchange", lamnad);
    };
  }, [oppen, ga, stang, sidor.length]);
  const starta = () => {
    setI(0);
    setOppen(true);
    ruta.current?.showModal();
    // Telefoner utan helskärm visar bildspelet i hela fönstret ändå.
    void ruta.current?.requestFullscreen?.().catch(() => undefined);
  };
  return (
    <>
      <button type="button" className="m-knapp" onClick={starta}>
        {t.visa}
      </button>
      <dialog ref={ruta} onClose={() => setOppen(false)} aria-label={t.visa} className="m-0 h-dvh max-h-none w-screen max-w-none bg-black p-0">
        {oppen ? (
          <div
            className="relative grid h-full w-full place-items-center overflow-hidden"
            onPointerDown={(e) => (fran.current = { x: e.clientX, y: e.clientY })}
            onPointerUp={(e) => {
              const f = fran.current;
              fran.current = null;
              if (!f || (e.target as HTMLElement).closest("a,button")) return;
              const dx = e.clientX - f.x;
              if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - f.y)) ga(dx < 0 ? 1 : -1);
              else if (Math.abs(dx) < 8) ga(e.clientX < innerWidth / 3 ? -1 : 1);
            }}
          >
            <div className="max-w-full touch-pan-y select-none" style={{ width: "min(100vw, calc(100dvh * 16 / 9))" }} aria-live="polite">
              <Sidan html={sidor[i]} />
            </div>
            {/* Nästa sidas bilder hämtas i förväg. */}
            {sidor[i + 1] ? (
              <div aria-hidden inert className="pointer-events-none absolute left-0 top-0 -z-10 w-screen opacity-0">
                <Sidan html={sidor[i + 1].replaceAll('loading="lazy" ', "")} />
              </div>
            ) : null}
            <div className="absolute bottom-3 right-3 flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-[13px] text-white">
              <button type="button" className="grid h-9 w-9 place-items-center disabled:opacity-40" aria-label={t.forra} disabled={i === 0} onClick={() => ga(-1)}>
                <Pilen bak />
              </button>
              <span className="tabular-nums">{t.sida(i + 1, sidor.length)}</span>
              <button type="button" className="grid h-9 w-9 place-items-center disabled:opacity-40" aria-label={t.nasta} disabled={i === sidor.length - 1} onClick={() => ga(1)}>
                <Pilen />
              </button>
              <button type="button" className="grid h-9 w-9 place-items-center" aria-label={t.stang} onClick={stang}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}

const Pilen = ({ bak = false }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={bak ? "rotate-180" : ""}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
