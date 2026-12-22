"use client";

import { ClubLogo, num, useRegistryClubs } from "./WordmarkClubs";
import type { LabClub } from "./WordmarkLab";

type Props = { selected: LabClub[]; all: boolean; onChange: (clubs: LabClub[]) => void; onAll: (all: boolean) => void; max: number };

/** En sökbar lista att bläddra i: en klubb, flera eller alla klubbar i registret. */
export function ClubPicker({ selected, all, onChange, onAll, max }: Props) {
  const { text, setText, page, more } = useRegistryClubs();
  const on = (id: string) => selected.some((c) => c.id === id);
  const toggle = (c: LabClub) => onChange(on(c.id) ? selected.filter((x) => x.id !== c.id) : [...selected, c].slice(0, max));
  const shown = page?.items ?? [];
  const extra = selected.filter((c) => !shown.some((x) => x.id === c.id));
  /** Än så länge går bara klubbar med vektoriserat, godkänt märke att välja; redan valda klubbar står kvar. */
  const valbar = (c: { vector?: { k: string } }) => c.vector?.k === "godkand";
  const row = (c: LabClub & { at?: string; onDark?: boolean; logo?: string; vector?: { k: string } }, kand = false) =>
    kand || valbar(c) ? (
      <li key={c.id}>
        <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[10px] px-2.5 py-1.5 transition-colors hover:bg-[var(--m-hov)]">
          <input type="checkbox" checked={on(c.id)} onChange={() => toggle({ id: c.id, name: c.name })} className="h-4 w-4 shrink-0 accent-[var(--m-ink)]" />
          <ClubLogo club={c} className="h-8 w-8 shrink-0 rounded-[7px] p-1" />
          <span className="min-w-0 truncate text-[14px] font-semibold">{c.name}</span>
        </label>
      </li>
    ) : (
      <li key={c.id}>
        <div aria-disabled className="flex min-h-[48px] cursor-not-allowed items-center gap-3 rounded-[10px] px-2.5 py-1.5">
          <input type="checkbox" disabled className="h-4 w-4 shrink-0 opacity-40" aria-label={`${c.name}: ej vektoriserad logga ännu`} />
          <span className="shrink-0 opacity-35 grayscale">
            <ClubLogo club={c} className="h-8 w-8 rounded-[7px] p-1" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[14px] text-[var(--m-muted)] opacity-70">{c.name}</span>
            <span className="block truncate text-[12px] text-[var(--m-muted)] opacity-70">Ej vektoriserad logga ännu</span>
          </span>
        </div>
      </li>
    );

  return (
    <div className="m-kort flex min-w-0 flex-col overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[var(--m-line)] p-4">
        <label className={`m-sok w-full ${all ? "opacity-50" : ""}`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4 4" strokeLinecap="round" />
          </svg>
          <span className="sr-only">Sök klubb</span>
          <input value={text} onChange={(e) => setText(e.target.value)} disabled={all} placeholder="Sök klubb eller ort" />
        </label>
        <label className="flex cursor-pointer items-center gap-3 px-2.5 text-[14px] font-semibold">
          <input type="checkbox" checked={all} onChange={(e) => onAll(e.target.checked)} className="h-4 w-4 shrink-0 accent-[var(--m-ink)]" />
          Alla klubbar{page && !text ? ` · ${num.format(page.total)}` : ""}
        </label>
      </div>
      <ul inert={all} className={`h-[340px] overflow-y-auto p-2 [scrollbar-width:thin] ${all ? "opacity-40" : ""}`} aria-label="Klubbar">
        {extra.map((c) => row(c, true))}
        {shown.map((c) => row(c))}
        {page && shown.length < page.total ? (
          <li>
            <button type="button" onClick={more} className="m-knapp-tyst m-liten mt-1 w-full">
              Visa fler
            </button>
          </li>
        ) : null}
        {!page ? <li className="m-dam px-2.5 py-4">Hämtar klubbar…</li> : null}
        {page && page.total === 0 ? <li className="m-dam px-2.5 py-4">Ingen klubb med klubbmärke matchar sökningen.</li> : null}
      </ul>
      <div className="m-dam flex min-h-[52px] items-center justify-between gap-2 border-t border-[var(--m-line)] px-4 py-2">
        <span>{all ? "Alla klubbar är valda" : selected.length ? `${selected.length} ${selected.length === 1 ? "klubb vald" : "klubbar valda"}${selected.length >= max ? ` · högst ${max}` : ""}` : "Ingen klubb vald"}</span>
        {all ? null : (
          <span className="flex gap-3">
            {shown.length ? (
              <button type="button" onClick={() => onChange([...selected, ...shown.filter((c) => valbar(c) && !on(c.id)).map((c) => ({ id: c.id, name: c.name }))].slice(0, max))} className="m-lank">
                Välj alla som visas
              </button>
            ) : null}
            {selected.length ? (
              <button type="button" onClick={() => onChange([])} className="m-lank text-[var(--m-muted)]">
                Rensa
              </button>
            ) : null}
          </span>
        )}
      </div>
    </div>
  );
}
