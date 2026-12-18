"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Kort } from "@/components/newwave/mall/Sidhuvud";

type Color = { name: string; hex: string };

/** New Waves produktfärger – det sortimentet finns i. */
const PRODUCT_COLORS: Color[] = [
  { name: "Svart", hex: "#111111" },
  { name: "Vit", hex: "#FFFFFF" },
  { name: "Offwhite", hex: "#F4F3EF" },
  { name: "Marinblå", hex: "#14243B" },
  { name: "Skogsgrön", hex: "#2F5D46" },
  { name: "Gråmelerad", hex: "#9A9CA1" },
  { name: "Sand", hex: "#C8B08C" },
  { name: "Röd", hex: "#C8102E" },
  { name: "Kungsblå", hex: "#1D4FA3" },
  { name: "Guld", hex: "#FBC323" },
];

const normalise = (v: string) => {
  const s = v.trim().replace(/^#?/, "#").toUpperCase();
  if (/^#[0-9A-F]{3}$/.test(s)) return `#${[...s.slice(1)].map((c) => c + c).join("")}`;
  return /^#[0-9A-F]{6}$/.test(s) ? s : null;
};

function Swatch({ color, on, onPick }: { color: Color; on: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      title={`${color.name} ${color.hex}`}
      aria-label={`${color.name} ${color.hex}`}
      aria-pressed={on}
      className={`h-8 w-8 shrink-0 rounded-[9px] shadow-[inset_0_0_0_1px_var(--m-line-2)] transition-transform duration-200 hover:scale-110 ${on ? "ring-2 ring-[var(--m-ink)] ring-offset-2" : ""}`}
      style={{ background: color.hex }}
    />
  );
}

export function BrandColors({ clubId, original, saved }: { clubId: string; original: Color[]; saved?: Color[] }) {
  const router = useRouter();
  const [colors, setColors] = useState<Color[]>(saved ?? original);
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = JSON.stringify(colors) !== JSON.stringify(saved ?? original);
  const custom = Boolean(saved);
  const clubColors = original.filter((o) => !PRODUCT_COLORS.some((p) => p.hex === o.hex));

  const set = (i: number, patch: Partial<Color>) => setColors((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const pick = (i: number, c: Color) => {
    set(i, c);
    setDraft(c.hex);
  };
  const setHex = (i: number, hex: string) => {
    set(i, { hex });
    setDraft(hex);
  };
  const toggle = (i: number) => {
    setOpen(open === i ? null : i);
    setDraft(colors[i].hex);
  };

  const save = async (palette: Color[] | null) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/newwave/brand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "colors", clubId, palette }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Fel ${res.status}`);
      if (!palette) setColors(original);
      setOpen(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Kort rubrik="Färger" className="self-start">
      <ul>
        {colors.map((c, i) => {
          const isOpen = open === i;
          return (
            <li key={i} className="border-t border-[var(--m-line)]">
              <button type="button" onClick={() => toggle(i)} aria-expanded={isOpen} className="flex min-h-[66px] w-full items-center gap-3.5 px-6 py-3 text-left transition-colors duration-200 hover:bg-[var(--m-hov)]">
                <span className="h-10 w-10 shrink-0 rounded-[12px] shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: c.hex }} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{c.name}</span>
                <span className="shrink-0 font-[family-name:var(--m-mono)] text-[12.5px] text-[var(--m-muted)]">{c.hex}</span>
                <span aria-hidden className={`m-rund h-8 w-8 transition-transform duration-300 ${isOpen ? "rotate-180" : ""}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
              </button>
              {isOpen ? (
                <div className="grid gap-4 px-6 pb-5 pt-1">
                  {clubColors.length ? (
                    <div>
                      <p className="m-oga-utan">Klubbens färger</p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {clubColors.map((o) => (
                          <Swatch key={o.hex} color={o} on={c.hex === o.hex} onPick={() => pick(i, o)} />
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <div>
                    <p className="m-oga-utan">New Waves produktfärger</p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {PRODUCT_COLORS.map((o) => (
                        <Swatch key={o.hex} color={o} on={c.hex === o.hex} onPick={() => pick(i, o)} />
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="relative h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-[12px] shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: c.hex }} title="Välj fritt">
                      <input type="color" value={c.hex} onChange={(e) => setHex(i, e.target.value.toUpperCase())} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label="Välj färg fritt" />
                    </label>
                    <input
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        const hex = normalise(e.target.value);
                        if (hex) set(i, { hex });
                      }}
                      placeholder="#FDEF04"
                      aria-label="Hexkod"
                      aria-invalid={!normalise(draft)}
                      spellCheck={false}
                      className={`m-in w-[118px] font-[family-name:var(--m-mono)] text-[16px] uppercase sm:text-[13px] ${normalise(draft) ? "" : "shadow-[inset_0_0_0_2px_var(--m-danger)]"}`}
                    />
                    <input value={c.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Färgens namn" maxLength={40} className="m-in min-w-0 flex-1 text-[16px] sm:text-[14px]" />
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {error || dirty || custom ? (
        <div className="grid gap-3 border-t border-[var(--m-line)] px-6 py-4">
          {error ? (
            <p role="alert" className="m-fel">
              {error}
            </p>
          ) : null}
          {dirty || custom ? (
            <div className="flex flex-wrap items-center gap-2">
              {dirty ? (
                <button type="button" className="m-knapp m-liten" disabled={busy || colors.some((c) => !c.name.trim())} onClick={() => save(colors)}>
                  {busy ? "Sparar…" : "Spara färger"}
                </button>
              ) : null}
              {dirty ? (
                <button type="button" className="m-knapp-tyst m-liten" disabled={busy} onClick={() => setColors(saved ?? original)}>
                  Ångra
                </button>
              ) : null}
              {custom && !dirty ? (
                <button type="button" className="m-lank text-[var(--m-muted)]" disabled={busy} onClick={() => save(null)}>
                  Återställ klubbens färger
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </Kort>
  );
}
