"use client";

import { Kryss } from "@/components/newwave/mall/Ruta";
import { type ClubFacts, isComplete, MAX_TEXT, MAX_VARIANTS, resolveText, STANDARD_VARIANT, TEXT_SOURCE_LABEL, TEXT_SOURCES, type TextChoice, type TextSource, type VariantChoice } from "./variants";

/**
 * Wordmarkets texter: för varje version var den stora och den lilla texten hämtar sin text. Med `sample` står vad
 * varje val blir för den klubben i listan ("Ort (Karlskrona)"), så att det syns vad som blir vad.
 */
/** `empty` är raden bredvid en egen text som inte är ifylld; utan den står ingenting. */
export function VariantRows({ value, onChange, sample, max = MAX_VARIANTS, empty = "" }: { value: VariantChoice[]; onChange: (v: VariantChoice[]) => void; sample?: ClubFacts; max?: number; empty?: string }) {
  const set = (i: number, v: VariantChoice) => onChange(value.map((x, j) => (j === i ? v : x)));
  return (
    <div className="grid gap-2">
      {value.map((v, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-2 shadow-[inset_0_0_0_1px_var(--m-line)] sm:flex-row sm:flex-wrap sm:items-center">
          {value.length > 1 ? <span className="m-oga-utan w-[84px] shrink-0 px-1.5">Version {i + 1}</span> : null}
          <TextPick label="Stor text" value={v.main} sample={sample} onChange={(main) => set(i, { ...v, main })} />
          <TextPick label="Liten text" value={v.sub} sample={sample} onChange={(sub) => set(i, { ...v, sub })} />
          <span className="m-dam min-w-0 flex-1 truncate px-1 text-[12.5px]">{isComplete(v) ? "" : empty}</span>
          {value.length > 1 ? (
            <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Ta bort version ${i + 1}`} className="m-rund m-kryss h-8 w-8 self-end sm:self-auto">
              <Kryss />
            </button>
          ) : null}
        </div>
      ))}
      {value.length < max ? (
        <button
          type="button"
          onClick={() => onChange([...value, { main: { ...(value.at(-1)?.main ?? STANDARD_VARIANT.main) }, sub: { from: "egen", text: "" } }])}
          className="m-knapp-tyst m-liten justify-self-start"
        >
          Lägg till en version med andra texter
        </button>
      ) : null}
    </div>
  );
}

/** Valet som det står i listan, med vad det blir för exempelklubben: "Ort (Karlskrona)". */
function optionLabel(s: TextSource, sample?: ClubFacts) {
  if (!sample || s === "mall" || s === "egen") return TEXT_SOURCE_LABEL[s];
  const text = resolveText({ from: s }, sample);
  return `${TEXT_SOURCE_LABEL[s]} (${!text ? "–" : text.length > 26 ? `${text.slice(0, 25)}…` : text})`;
}

function TextPick({ label, value, sample, onChange }: { label: string; value: TextChoice; sample?: ClubFacts; onChange: (v: TextChoice) => void }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {/* Etiketten tar den plats den behöver: "Stor text" är längre på tyska. */}
      <label className="relative flex h-9 min-w-0 max-w-[300px] shrink-0 items-center rounded-full bg-[var(--m-surface)] pl-3.5 shadow-[inset_0_0_0_1px_var(--m-line-2)] focus-within:shadow-[inset_0_0_0_2px_var(--m-accent)]">
        <span className="min-w-[62px] shrink-0 pr-2 text-[11.5px] text-[var(--m-muted)]">{label}</span>
        <select
          value={value.from}
          onChange={(e) => onChange({ from: e.target.value as TextChoice["from"], ...(e.target.value === "egen" ? { text: value.text ?? "" } : {}) })}
          className="h-9 min-w-0 flex-1 appearance-none truncate rounded-r-full bg-transparent pr-8 text-[13px] font-semibold text-[var(--m-ink)] outline-none"
        >
          {TEXT_SOURCES.map((s) => (
            <option key={s} value={s}>
              {optionLabel(s, sample)}
            </option>
          ))}
        </select>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--m-muted)]" aria-hidden>
          <path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </label>
      {value.from === "egen" ? (
        <label className="min-w-0">
          <span className="sr-only">{label}, egen text</span>
          <input
            value={value.text ?? ""}
            onChange={(e) => onChange({ from: "egen", text: e.target.value })}
            maxLength={MAX_TEXT}
            placeholder="T.ex. Norra"
            className="m-in h-9 min-h-9 w-[130px] rounded-full px-3.5 text-[13px]"
          />
        </label>
      ) : null}
    </span>
  );
}
