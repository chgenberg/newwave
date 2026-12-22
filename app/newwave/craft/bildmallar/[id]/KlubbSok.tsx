"use client";

import { useEffect, useMemo, useState } from "react";

export type Klubb = { id: string; namn: string; ort?: string; farger?: string[] };

/** Klubbregistret i kort form (app/api/v1/craft/clubs), hämtat en gång per sida. */
let register: Promise<Klubb[]> | null = null;
const hamta = () =>
  (register ??= fetch("/api/v1/craft/clubs?v=4")
    .then((r) => r.json())
    .then((j: { clubs: string[][] }) => j.clubs.map((c) => ({ id: c[0], namn: c[1], ort: c[3] || undefined, farger: c[5] ? c[5].split(",") : [] })))
    .catch(() => {
      register = null;
      return [];
    }));

const enkel = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/** Sök en klubb i registret: namnet, och upp till sex träffar under fältet. */
export function KlubbSok({ id, etikett, vald, onVal }: { id: string; etikett: string; vald: Klubb | null; onVal: (k: Klubb | null) => void }) {
  const [klubbar, setKlubbar] = useState<Klubb[]>([]);
  const [q, setQ] = useState("");
  const [oppen, setOppen] = useState(false);
  useEffect(() => {
    let med = true;
    hamta().then((k) => med && setKlubbar(k));
    return () => {
      med = false;
    };
  }, []);
  const traffar = useMemo(() => {
    const s = enkel(q.trim());
    if (s.length < 2) return [];
    const borjar = klubbar.filter((k) => enkel(k.namn).startsWith(s));
    const inne = klubbar.filter((k) => !enkel(k.namn).startsWith(s) && enkel(k.namn).includes(s));
    return [...borjar, ...inne].slice(0, 6);
  }, [q, klubbar]);
  return (
    <div className="m-falt relative">
      <label htmlFor={id}>{etikett}</label>
      <input
        id={id}
        value={oppen ? q : (vald?.namn ?? q)}
        placeholder="Sök klubb"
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
        }}
      />
      {oppen && traffar.length ? (
        <ul id={`${id}-lista`} role="listbox" className="m-kort absolute inset-x-0 top-full z-20 mt-1 grid overflow-hidden p-1 shadow-[0_18px_40px_-20px_var(--m-djup)]">
          {traffar.map((k) => (
            <li key={k.id} role="option" aria-selected={vald?.id === k.id}>
              <button
                type="button"
                className="flex w-full items-baseline justify-between gap-3 rounded-[var(--m-r-sm)] border-0 bg-transparent px-3 py-2.5 text-left text-[14px] text-[var(--m-ink)] hover:bg-[var(--m-hov)]"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onVal(k);
                  setQ("");
                  setOppen(false);
                }}
              >
                <span className="truncate font-semibold">{k.namn}</span>
                {k.ort ? <span className="m-dam shrink-0 text-[12.5px]">{k.ort}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
