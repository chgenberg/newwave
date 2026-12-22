"use client";

/* eslint-disable @next/next/no-img-element -- mallens foto hämtas med inloggningen */
import { useMemo, useState } from "react";
import { mallTraffar, type Mallval } from "@/lib/bildmallar/val";

export type { Mallval };

/** Välj en mall på namnet, med en liten bild. */
export function MallSok({ id, etikett, mallar, vald, onVal }: { id: string; etikett: string; mallar: readonly Mallval[]; vald: Mallval | null; onVal: (m: Mallval | null) => void }) {
  const [q, setQ] = useState("");
  const [oppen, setOppen] = useState(false);
  const traffar = useMemo(() => mallTraffar(mallar, q).slice(0, 7), [mallar, q]);
  return (
    <div className="m-falt relative">
      <label htmlFor={id}>{etikett}</label>
      <input
        id={id}
        value={oppen ? q : (vald?.namn ?? "")}
        placeholder="Sök mall"
        autoComplete="off"
        role="combobox"
        aria-expanded={oppen && traffar.length > 0}
        aria-controls={`${id}-lista`}
        onFocus={() => {
          setOppen(true);
          setQ("");
        }}
        onBlur={() => setTimeout(() => setOppen(false), 150)}
        onChange={(e) => {
          setQ(e.target.value);
          setOppen(true);
          if (!e.target.value) onVal(null);
        }}
      />
      {oppen && traffar.length ? (
        <ul id={`${id}-lista`} role="listbox" className="m-kort absolute inset-x-0 top-full z-20 mt-1 grid overflow-hidden p-1 shadow-[0_18px_40px_-20px_var(--m-djup)]">
          {traffar.map((m) => (
            <li key={m.id} role="option" aria-selected={vald?.id === m.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-[var(--m-r-sm)] border-0 bg-transparent px-2 py-1.5 text-left text-[14px] text-[var(--m-ink)] hover:bg-[var(--m-hov)]"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onVal(m);
                  setOppen(false);
                }}
              >
                <span className="m-bild h-11 w-9 shrink-0">
                  <img src={`/api/v1/bildmallar/${m.id}/foto?w=160`} alt="" loading="lazy" />
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold">{m.namn}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
