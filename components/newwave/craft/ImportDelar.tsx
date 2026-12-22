"use client";

import type { Candidate, Reading } from "@/lib/newwave/wordmark/importSvg";
import type { ColorSlot } from "@/lib/newwave/wordmark/schema";

/** Det som läsagentens tolkning (DesignImport) och utpekandet för hand (PekaUt) har gemensamt. */

const COLOR_CHOICES: { value: ColorSlot | "auto"; label: string }[] = [
  { value: "auto", label: "Automatiskt" },
  { value: "primary", label: "Klubbens huvudfärg" },
  { value: "secondary", label: "Klubbens andrafärg" },
  { value: "on", label: "På huvudfärgen" },
  { value: "ink", label: "Svart" },
  { value: "paper", label: "Plaggets färg" },
];

/** Bilden av designen har 4 % luft runt om; delarnas rutor är i enheter där designens längsta sida är 1000. */
const PAD = 40;

/** Var en del sitter i bilden, i procent av bilden. */
export function partRect(c: Candidate, aspect: number) {
  const [w, h] = aspect >= 1 ? [1000 + 2 * PAD, (1000 + 2 * PAD) / aspect] : [(1000 + 2 * PAD) * aspect, 1000 + 2 * PAD];
  const [x, y, bw, bh] = c.box;
  return { x: ((x + PAD) / w) * 100, y: ((y + PAD) / h) * 100, w: (bw / w) * 100, h: (bh / h) * 100 };
}
export function partBox(c: Candidate, aspect: number) {
  const r = partRect(c, aspect);
  return { left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` };
}

export const select = "h-8 min-w-0 rounded-[8px] border-0 bg-[var(--m-falt)] px-2 text-[12.5px] text-[var(--m-ink)] shadow-[inset_0_0_0_1px_var(--m-line)] outline-none focus:shadow-[inset_0_0_0_2px_var(--m-accent)]";
export const panelHead = "m-oga-utan flex h-10 shrink-0 items-center border-b border-[var(--m-line)] px-4";

/** Filens färger och vad de blir i mallen: klubbens färger, svart eller plaggets färg. */
export function Farger({ candidates, reading, onChange }: { candidates: Candidate[]; reading: Reading; onChange: (r: Reading) => void }) {
  const hexes = [...new Set(candidates.flatMap((c) => c.colors))];
  return (
    <>
      <h4 className={`${panelHead} border-t`}>Färger</h4>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-3 gap-y-1 p-2">
        {hexes.map((h) => (
          <li key={h} className="flex h-10 items-center gap-2 px-2">
            <span className="h-5 w-5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: h }} />
            <span className="w-[62px] shrink-0 font-[family-name:var(--m-mono)] text-[11px] uppercase text-[var(--m-muted)]">{h}</span>
            <select
              value={reading.colors[h] ?? "auto"}
              onChange={(e) => {
                const colors = { ...reading.colors };
                if (e.target.value === "auto") delete colors[h];
                else colors[h] = e.target.value as ColorSlot;
                onChange({ ...reading, colors });
              }}
              aria-label={`Färgen ${h}`}
              className={`${select} m-pil flex-1`}
            >
              {COLOR_CHOICES.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </>
  );
}
