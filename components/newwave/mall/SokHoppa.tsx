"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MenyVal } from "./meny";

const enkelt = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Sök och hoppa (⌘K): skriv några bokstäver, pilarna väljer, Enter går dit. */
export function SokHoppa({ val, onClose }: { val: MenyVal[]; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [vald, setVald] = useState(0);
  const falt = useRef<HTMLInputElement>(null);
  const traffar = useMemo(() => {
    const t = enkelt(q.trim());
    const unika = val.filter((v, i) => val.findIndex((w) => w.href === v.href) === i);
    return t ? unika.filter((v) => enkelt(v.label).includes(t)) : unika;
  }, [q, val]);

  useEffect(() => {
    falt.current?.focus();
    const fore = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = fore;
    };
  }, []);

  const ga = (href: string) => {
    onClose();
    router.push(href);
  };

  const tangent = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setVald((i) => Math.min(i + 1, traffar.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setVald((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && traffar[vald]) ga(traffar[vald].href);
  };

  return (
    <>
      <div className="m-skugga" aria-hidden onClick={onClose} />
      <div className="m-palett" role="dialog" aria-modal="true" aria-label="Sök och hoppa" onKeyDown={tangent}>
        <input
          ref={falt}
          className="m-palett-falt"
          value={q}
          onChange={(e) => (setQ(e.target.value), setVald(0))}
          placeholder="Sök och hoppa"
          aria-controls="m-palett-lista"
          aria-activedescendant={traffar[vald] ? `m-palett-${vald}` : undefined}
        />
        <ul id="m-palett-lista" role="listbox" className="m-palett-lista">
          {traffar.length ? (
            traffar.map((v, i) => (
              <li key={v.href} id={`m-palett-${i}`} role="option" aria-selected={i === vald}>
                <button type="button" onMouseEnter={() => setVald(i)} onClick={() => ga(v.href)}>
                  {v.label}
                </button>
              </li>
            ))
          ) : (
            <li className="m-palett-tomt">Inget hittades.</li>
          )}
        </ul>
      </div>
    </>
  );
}
