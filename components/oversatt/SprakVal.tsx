"use client";

import { useEffect, useRef, useState } from "react";
import { sidansSprak } from "@/lib/oversatt/nu";
import { GRANSSNITT, type Granssnitt, SPRAK_NAMN } from "@/lib/oversatt/sprak";

/** Flaggorna ritas som bild: Windows visar bokstäver i stället för flaggor som tecken. Alla är beskurna till en cirkel. */
const FLAGGA: Record<Granssnitt, React.ReactNode> = {
  sv: (
    <>
      <path fill="#006AA7" d="M0 0h24v24H0z" />
      <path fill="#FECC02" d="M7 0h4v24H7zM0 10h24v4H0z" />
    </>
  ),
  nb: (
    <>
      <path fill="#BA0C2F" d="M0 0h24v24H0z" />
      <path fill="#FFF" d="M6 0h6v24H6zM0 9h24v6H0z" />
      <path fill="#00205B" d="M7.5 0h3v24h-3zM0 10.5h24v3H0z" />
    </>
  ),
  da: (
    <>
      <path fill="#C8102E" d="M0 0h24v24H0z" />
      <path fill="#FFF" d="M7.2 0h3.6v24H7.2zM0 10.2h24v3.6H0z" />
    </>
  ),
  de: (
    <>
      <path fill="#000" d="M0 0h24v8H0z" />
      <path fill="#D00" d="M0 8h24v8H0z" />
      <path fill="#FFCE00" d="M0 16h24v8H0z" />
    </>
  ),
};

function Flagga({ sprak }: { sprak: Granssnitt }) {
  return (
    <span className="sprak-flagga" aria-hidden>
      <svg viewBox="0 0 24 24">{FLAGGA[sprak]}</svg>
    </span>
  );
}

type Props = {
  /** Fast uppe till höger, för sidor vars huvud inte har en egen språkknapp. Göms när en annan finns på sidan. */
  fast?: boolean;
  /** På mörk botten. */
  mork?: boolean;
  /** Språket som visas, om sidan har ett annat än gränssnittet (sportbutiken i Tyskland). */
  nu?: Granssnitt;
  className?: string;
};

/** Språkvalet: en flagga längst upp till höger som öppnar en lista. Valet laddar om sidan på det nya språket. */
export function SprakVal({ fast, mork, nu, className = "" }: Props) {
  const sprak = nu ?? sidansSprak();
  const [oppen, setOppen] = useState(false);
  const rot = useRef<HTMLDivElement>(null);
  const knapp = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!oppen) return;
    const ute = (e: PointerEvent) => !rot.current?.contains(e.target as Node) && setOppen(false);
    const tangent = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOppen(false);
        knapp.current?.focus();
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const val = [...(rot.current?.querySelectorAll<HTMLElement>("[data-sprak]") ?? [])];
      if (!val.length) return;
      e.preventDefault();
      const i = val.indexOf(document.activeElement as HTMLElement);
      val[(i + (e.key === "ArrowDown" ? 1 : -1) + val.length) % val.length].focus();
    };
    document.addEventListener("pointerdown", ute);
    document.addEventListener("keydown", tangent);
    return () => {
      document.removeEventListener("pointerdown", ute);
      document.removeEventListener("keydown", tangent);
    };
  }, [oppen]);

  return (
    <div ref={rot} className={`sprakval ${fast ? "sprakval-fast" : "sprakval-huvud"} ${mork ? "sprakval-mork" : ""} ${className}`}>
      <button ref={knapp} type="button" className="sprak-knapp" aria-haspopup="true" aria-expanded={oppen} aria-label={`Språk: ${SPRAK_NAMN[sprak]}`} onClick={() => setOppen((o) => !o)}>
        <Flagga sprak={sprak} />
      </button>
      {oppen ? (
        <ul className="sprak-lista">
          {GRANSSNITT.map((s) => (
            <li key={s}>
              <a
                data-sprak={s}
                translate="no"
                lang={s}
                hrefLang={s}
                href={`/oversatt/byt?sprak=${s}`}
                aria-current={s === sprak ? "true" : undefined}
                // Tillbaka till samma sida med samma val i adressen.
                onClick={(e) => (e.currentTarget.href = `/oversatt/byt?${new URLSearchParams({ sprak: s, till: location.pathname + location.search })}`)}
              >
                <Flagga sprak={s} />
                {SPRAK_NAMN[s]}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
