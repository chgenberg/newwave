"use client";

import { useState } from "react";
import { LAYOUT, MARK_LABEL, PLACE_LABEL, STRIPE_PLACES, type LayoutMark, type LayoutStripes, type MarkAt, type ScarfLayout, type StripeDir } from "@/lib/scarfLayout";

/**
 * Upplägget på en halsduk som följer en skiss eller Logopanelen: bottnens färg, ränderna och märkets plats. Allt
 * ändras direkt här och stickas om utan språkmodellen; måtten rättas av receptet så att de alltid går att sticka.
 */

const LEGEND = "text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#86868B]";
const CHIP = (on: boolean) => `inline-flex h-9 items-center rounded-full border px-3.5 text-[13.5px] font-medium transition ${on ? "border-[#1D1D1F] bg-[#1D1D1F] text-white" : "border-black/[0.12] text-[#1D1D1F] hover:border-black/40"}`;

const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();

/** Färgprickar att välja bland, och en egen färg sist. */
function Swatches({ value, options, onPick, label }: { value: string; options: string[]; onPick: (hex: string) => void; label: string }) {
  const own = !options.some((o) => same(o, value));
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {options.map((hex) => (
        <button key={hex} type="button" aria-label={hex} aria-pressed={same(hex, value)} onClick={() => onPick(hex)} className={`h-8 w-8 rounded-full border transition ${same(hex, value) ? "border-[#1D1D1F] ring-2 ring-[#1D1D1F] ring-offset-2" : "border-black/15 hover:border-black/40"}`} style={{ background: hex }} />
      ))}
      <label className={`relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border text-[15px] text-[#424245] ${own ? "border-[#1D1D1F] ring-2 ring-[#1D1D1F] ring-offset-2" : "border-dashed border-black/30 hover:border-black/60"}`} style={own ? { background: value } : undefined} title="Egen färg">
        {!own && "+"}
        <input type="color" aria-label={`${label}: egen färg`} value={value.toLowerCase()} onChange={(e) => onPick(e.target.value.toUpperCase())} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
    </div>
  );
}

function Mm({ label, value, range, onChange }: { label: string; value: number; range: [number, number]; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="text-[12px] text-[#86868B]">{label}</span>
      <span className="mt-1 flex h-11 items-center rounded-xl bg-[#F5F5F7] pr-3 focus-within:ring-2 focus-within:ring-[#1D1D1F]">
        <input type="number" inputMode="numeric" min={range[0]} max={range[1]} value={value} onChange={(e) => onChange(Math.min(range[1], Math.max(0, Math.round(Number(e.target.value) || 0))))} onBlur={() => onChange(Math.min(range[1], Math.max(range[0], value)))} className="h-full w-full min-w-0 bg-transparent px-3.5 text-[15px] outline-none" />
        <span className="text-[13px] text-[#86868B]">mm</span>
      </span>
    </label>
  );
}

const NEW_STRIPES = (color: string): LayoutStripes => ({ dir: "langs", place: "kant", colors: [color], mm: 9, gap: 24, first: 30 });

export function LayoutEdit({ ground, layout, swatches, onGround, onLayout }: { ground: string; layout: ScarfLayout; swatches: string[]; onGround: (hex: string) => void; onLayout: (next: ScarfLayout) => void }) {
  /** Randen vars färg ändras just nu. */
  const [at, setAt] = useState(0);
  const { stripes, mark } = layout;
  const options = [...new Set([...swatches, "#FFFFFF", "#0A0A0A"].map((h) => h.toUpperCase()))];
  const contrast = options.find((o) => !same(o, ground)) ?? "#0A0A0A";
  const setStripes = (next: LayoutStripes | null) => onLayout({ ...layout, stripes: next });
  const setMark = (next: LayoutMark | null) => onLayout({ ...layout, mark: next });
  const dir = (d: StripeDir | null) => {
    if (!d) return setStripes(null);
    const base = stripes ?? NEW_STRIPES(contrast);
    if (base.dir === d && stripes) return;
    // Tvärränder är bredare än längsränder: byter man håll får måtten ett rimligt utgångsläge.
    setStripes({ ...base, dir: d, place: STRIPE_PLACES[d][0], ...(d === "tvars" ? { mm: Math.max(base.mm, 40), gap: Math.max(base.gap, 40) } : { mm: Math.min(base.mm, 12), gap: Math.min(base.gap, 30) }) });
  };
  const current = stripes ? Math.min(at, stripes.colors.length - 1) : 0;

  return (
    <div className="mt-5 space-y-4 border-t border-black/[0.08] pt-4">
      <fieldset>
        <legend className={LEGEND}>Botten</legend>
        <div className="mt-2">
          <Swatches label="Bottnens färg" value={ground} options={options} onPick={onGround} />
        </div>
      </fieldset>

      <fieldset>
        <legend className={LEGEND}>Ränder</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(
            [
              [null, "Inga"],
              ["langs", "Längs"],
              ["tvars", "Tvärs"],
            ] as const
          ).map(([d, label]) => (
            <button key={label} type="button" aria-pressed={(stripes?.dir ?? null) === d} onClick={() => dir(d)} className={CHIP((stripes?.dir ?? null) === d)}>
              {label}
            </button>
          ))}
        </div>
        {stripes && (
          <div className="mt-3 space-y-3">
            <div>
              <p className="text-[12px] text-[#86868B]">{stripes.dir === "langs" ? "Ränderna från vänster, med märkets ände nedåt" : "Ränderna från änden"}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {stripes.colors.map((hex, i) => (
                  <button key={i} type="button" aria-label={`Rand ${i + 1}`} aria-pressed={i === current} onClick={() => setAt(i)} className={`h-9 w-7 rounded-md border transition ${i === current ? "border-[#1D1D1F] ring-2 ring-[#1D1D1F] ring-offset-2" : "border-black/15 hover:border-black/40"}`} style={{ background: hex }} />
                ))}
                {stripes.colors.length < LAYOUT.colors && (
                  <button
                    type="button"
                    aria-label="Lägg till en rand"
                    onClick={() => {
                      setStripes({ ...stripes, colors: [...stripes.colors, options.find((o) => !same(o, ground) && !stripes.colors.some((c) => same(c, o))) ?? contrast] });
                      setAt(stripes.colors.length);
                    }}
                    className="flex h-9 w-7 items-center justify-center rounded-md border border-dashed border-black/30 text-[15px] text-[#424245] hover:border-black/60"
                  >
                    +
                  </button>
                )}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                <Swatches label={`Färg på rand ${current + 1}`} value={stripes.colors[current]} options={options} onPick={(hex) => setStripes({ ...stripes, colors: stripes.colors.map((c, i) => (i === current ? hex : c)) })} />
                {stripes.colors.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setStripes({ ...stripes, colors: stripes.colors.filter((_, i) => i !== current) });
                      setAt(Math.max(0, current - 1));
                    }}
                    className="text-[13px] text-[#86868B] underline decoration-black/20 underline-offset-4 hover:text-[#1D1D1F]"
                  >
                    Ta bort randen
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {STRIPE_PLACES[stripes.dir].map((p) => (
                <button key={p} type="button" aria-pressed={stripes.place === p} onClick={() => setStripes({ ...stripes, place: p })} className={CHIP(stripes.place === p)}>
                  {PLACE_LABEL[p]}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Mm label="Bredd" value={stripes.mm} range={LAYOUT.mm} onChange={(mm) => setStripes({ ...stripes, mm })} />
              <Mm label="Mellanrum" value={stripes.gap} range={LAYOUT.gap} onChange={(gap) => setStripes({ ...stripes, gap })} />
              {stripes.dir === "langs" && stripes.place !== "mitt" && <Mm label="Från kanten" value={stripes.first} range={LAYOUT.first} onChange={(first) => setStripes({ ...stripes, first })} />}
            </div>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className={LEGEND}>Märket</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={!mark} onClick={() => setMark(null)} className={CHIP(!mark)}>
            Inget
          </button>
          {(Object.keys(MARK_LABEL) as MarkAt[]).map((m) => (
            <button key={m} type="button" aria-pressed={mark?.at === m} onClick={() => setMark({ at: m, panel: mark?.panel ?? "#FFFFFF", hangs: mark?.hangs ?? m !== "mitt" })} className={CHIP(mark?.at === m)}>
              {MARK_LABEL[m]}
            </button>
          ))}
        </div>
        {mark && (
          <div className="mt-3 space-y-3">
            <div>
              <p className="text-[12px] text-[#86868B]">Fältet bakom märket</p>
              <div className="mt-1.5">
                <Swatches label="Fältets färg" value={mark.panel} options={options} onPick={(panel) => setMark({ ...mark, panel })} />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={mark.hangs} onClick={() => setMark({ ...mark, hangs: true })} className={CHIP(mark.hangs)}>
                Står rätt när den hänger
              </button>
              <button type="button" aria-pressed={!mark.hangs} onClick={() => setMark({ ...mark, hangs: false })} className={CHIP(!mark.hangs)}>
                Står rätt när den ligger
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </div>
  );
}
