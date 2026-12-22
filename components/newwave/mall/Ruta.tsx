"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/** Falskt på servern och medan sidan tas över i webbläsaren: rutan ligger i dokumentet, som inte finns på servern. */
const aldrig = () => () => {};
const useKlient = () => useSyncExternalStore(aldrig, () => true, () => false);

const Stang = createContext<() => void>(() => {});
/** Stänger rutan man står i (för en knapp inne i rutan). */
export const useStangRuta = () => useContext(Stang);

export const Kryss = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

export const Punkter = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <circle cx="5" cy="12" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="19" cy="12" r="1.7" />
  </svg>
);

/**
 * Rutan från höger (mallen): öppnas med knappen, stängs med krysset, Esc eller ett klick bredvid. Det som behövs
 * sällan, och formulär som inte ska stå framme, ligger här.
 */
export function Ruta({
  knapp,
  titel,
  bred,
  extra = "",
  oppen: styrd,
  onStang,
  last = false,
  stang = "Stäng",
  children,
}: {
  /** Knappen som öppnar rutan. Utan den styrs rutan utifrån med `oppen` och `onStang`. */
  knapp?: { label: React.ReactNode; className?: string; aria?: string; disabled?: boolean; title?: string };
  titel: string;
  bred?: boolean;
  /** Extra klasser på rutan, t.ex. en egen bredd. */
  extra?: string;
  oppen?: boolean;
  onStang?: () => void;
  /** Medan något pågår i rutan: den går inte att stänga. */
  last?: boolean;
  /** Kryssets namn, på en sida med ett annat språk. */
  stang?: string;
  children: React.ReactNode;
}) {
  const [egen, setEgen] = useState(false);
  const klient = useKlient();
  const oppen = (styrd ?? egen) && klient;
  const setOppen = useCallback(
    (v: boolean) => {
      if (!v && last) return;
      setEgen(v);
      if (!v) onStang?.();
    },
    [onStang, last],
  );
  const id = useId();
  const ruta = useRef<HTMLDivElement>(null);
  const tillbaka = useRef<HTMLButtonElement>(null);
  // Fokus in i rutan när den öppnas, och tillbaka till knappen när den stängs.
  useEffect(() => {
    if (!oppen) return;
    const knappen = tillbaka.current;
    ruta.current?.querySelector<HTMLElement>("input, select, textarea, button:not([data-stang])")?.focus();
    return () => knappen?.focus();
  }, [oppen]);
  useEffect(() => {
    if (!oppen) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOppen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [oppen, setOppen]);
  return (
    <>
      {knapp ? (
        <button ref={tillbaka} type="button" className={knapp.className ?? "m-knapp"} aria-label={knapp.aria} title={knapp.title} disabled={knapp.disabled} aria-haspopup="dialog" aria-expanded={oppen} onClick={() => setOppen(true)}>
          {knapp.label}
        </button>
      ) : null}
      {oppen
        ? createPortal(
            <Stang.Provider value={() => setOppen(false)}>
              <div className="m-skugga" aria-hidden onClick={() => setOppen(false)} />
              <div ref={ruta} className={`${bred ? "m-ruta m-ruta-bred" : "m-ruta"} ${extra}`.trim()} role="dialog" aria-modal="true" aria-labelledby={id}>
                <div className="m-rut-huvud">
                  <h2 id={id} className="m-rut-titel">
                    {titel}
                  </h2>
                  <button type="button" data-stang className="m-rund m-kryss" aria-label={stang} disabled={last} onClick={() => setOppen(false)}>
                    <Kryss />
                  </button>
                </div>
                {children}
              </div>
            </Stang.Provider>,
            document.body,
          )
        : null}
    </>
  );
}
