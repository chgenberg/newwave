"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Kryss } from "@/components/newwave/mall/Ruta";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import type { OwnRule, RuleScope } from "@/lib/newwave/store";

const SCOPE: Record<RuleScope, { label: string; who: string }> = {
  allt: { label: "Allt", who: "Alla agenter" },
  motiv: { label: "Motiv och tryck", who: "Designagenten och granskaren" },
  texter: { label: "Texter", who: "Contentagenten" },
  bilder: { label: "Foton och bilder", who: "Fotografen och granskaren" },
};
const SCOPES = Object.keys(SCOPE) as RuleScope[];

const IDEAS = [
  "Skriv alltid Åsa IF, aldrig ÅIF",
  "Inga bilder med alkohol, snus eller vadslagning",
  "Pingisen och innebandyn ska synas lika mycket som fotbollen",
  "Nämn aldrig resultat mot andra klubbar",
];

type Draft = { text: string; scope: RuleScope }[];

async function call<T>(body: unknown): Promise<T> {
  const res = await fetch("/api/v1/newwave/brand", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Fel ${res.status}`);
  return json as T;
}

function ScopeSelect({ value, onChange }: { value: RuleScope; onChange: (s: RuleScope) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as RuleScope)}
      aria-label="Gäller"
      className="m-in m-pil min-h-9 w-auto shrink-0 rounded-[var(--m-r-pill)] pl-3.5 text-[13px] font-semibold"
    >
      {SCOPES.map((s) => (
        <option key={s} value={s}>
          {SCOPE[s].label}
        </option>
      ))}
    </select>
  );
}

/** Pilen på en hopfällbar rad. */
const Pil = () => (
  <span aria-hidden className="m-rund h-8 w-8 transition-transform duration-300 group-open:rotate-180">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 9 6 6 6-6" />
    </svg>
  </span>
);

/** Klubbens regelbok: egna regler med kansliets ord, tolkade av regelagenten, plus grundregler och Crafts regler. */
export function ClubRules({ clubId, base, craft, initial }: { clubId: string; base: string[]; craft: string[]; initial: OwnRule[] }) {
  const router = useRouter();
  const [rules, setRules] = useState(initial);
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [conflict, setConflict] = useState("");
  const [busy, setBusy] = useState<null | "interpret" | "save">(null);
  const [error, setError] = useState<string | null>(null);

  const save = async (next: OwnRule[]) => {
    setBusy("save");
    setError(null);
    try {
      await call({ action: "rules", clubId, rules: next });
      setRules(next);
      router.refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const interpret = async () => {
    if (text.trim().length < 3) return;
    setBusy("interpret");
    setError(null);
    try {
      const out = await call<{ rules: Draft; conflict: string }>({ action: "interpret", clubId, text: text.trim() });
      setDraft(out.rules.length ? out.rules : [{ text: text.trim(), scope: "allt" }]);
      setConflict(out.conflict);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const add = async () => {
    if (!draft) return;
    const now = new Date().toISOString();
    const added = draft
      .filter((d) => d.text.trim().length > 2)
      .map((d, i) => ({ id: `r-${Date.now().toString(36)}-${i}`, text: d.text.trim(), scope: d.scope, original: text.trim(), addedAt: now }));
    if (await save([...rules, ...added])) {
      setDraft(null);
      setText("");
      setConflict("");
    }
  };

  const total = base.length + rules.length + craft.length;

  return (
    <Kort rubrik="Regelbok" slut={<span className="m-antal">{total}</span>}>
      <div className="m-falt border-t border-[var(--m-line)] px-6 py-5">
        <label htmlFor="rule">Lägg till en egen regel</label>
        <textarea
          id="rule"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setDraft(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void interpret();
          }}
          rows={2}
          placeholder="T.ex. vi vill inte att det står ÅIF någonstans, det ska alltid vara Åsa IF"
          className="min-h-[72px] resize-none text-[16px] [field-sizing:content] sm:text-[14.5px]"
        />
        {!text ? (
          <div className="m-val">
            {IDEAS.map((i) => (
              <button key={i} type="button" onClick={() => setText(i)} className="h-auto min-h-9 py-2 text-left text-[13px] font-medium leading-snug text-[var(--m-muted)]">
                {i}
              </button>
            ))}
          </div>
        ) : null}

        {draft ? (
          <div className="mt-2 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
            <p className="m-oga-utan">Så förstår agenten det</p>
            <ul className="mt-3 space-y-2.5">
              {draft.map((d, i) => (
                <li key={i} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    value={d.text}
                    onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                    aria-label={`Regel ${i + 1}`}
                    className="m-in min-w-0 flex-1 bg-[var(--m-surface)] text-[16px] sm:text-[14px]"
                  />
                  <div className="flex items-center gap-2">
                    <ScopeSelect value={d.scope} onChange={(scope) => setDraft(draft.map((x, j) => (j === i ? { ...x, scope } : x)))} />
                    {draft.length > 1 ? (
                      <button type="button" aria-label="Ta bort" onClick={() => setDraft(draft.filter((_, j) => j !== i))} className="m-rund m-kryss h-8 w-8">
                        <Kryss />
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
            <p className="m-dam mt-3">Följs av: {[...new Set(draft.map((d) => SCOPE[d.scope].who))].join(" · ")}</p>
            {conflict ? (
              <p className="mt-3 rounded-[var(--m-r-sm)] bg-[var(--m-orange-bg)] p-3 text-[13.5px] text-[var(--m-orange)]">
                <span className="font-semibold">Krockar kanske:</span> {conflict}
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="m-knapp m-liten" disabled={busy !== null} onClick={add}>
                {busy === "save" ? "Sparar…" : "Lägg till i regelboken"}
              </button>
              <button type="button" className="m-knapp-tyst m-liten" disabled={busy !== null} onClick={() => setDraft(null)}>
                Avbryt
              </button>
            </div>
          </div>
        ) : (
          <div>
            <button type="button" className="m-knapp" disabled={busy !== null || text.trim().length < 3} onClick={interpret}>
              {busy === "interpret" ? "Agenten tolkar…" : "Tolka regeln"}
            </button>
          </div>
        )}
        {error ? (
          <p role="alert" className="m-fel">
            {error}
          </p>
        ) : null}
      </div>

      {rules.length ? (
        <div>
          <div className="m-rad m-th grid-cols-[minmax(0,1fr)_auto]">
            <span>Era egna regler</span>
            <span>{rules.length}</span>
          </div>
          <ul>
            {rules.map((r) => (
              <li key={r.id} className="m-rad grid-cols-[minmax(0,1fr)_32px] gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto_32px]">
                <div className="col-start-1 row-start-1 min-w-0">
                  <p className="text-[14.5px] font-semibold [overflow-wrap:anywhere]">{r.text}</p>
                  <p className="m-dam mt-0.5">Följs av: {SCOPE[r.scope].who}</p>
                  {r.original && r.original !== r.text ? (
                    <div className="m-dam mt-0.5 truncate" title={r.original}>
                      Ni skrev: ”{r.original}”
                    </div>
                  ) : null}
                </div>
                <div className="col-start-1 row-start-2 sm:col-start-2 sm:row-start-1">
                  <ScopeSelect value={r.scope} onChange={(scope) => save(rules.map((x) => (x.id === r.id ? { ...x, scope } : x)))} />
                </div>
                <button
                  type="button"
                  aria-label={`Ta bort regeln ${r.text}`}
                  disabled={busy !== null}
                  onClick={() => save(rules.filter((x) => x.id !== r.id))}
                  className="m-rund m-kryss col-start-2 row-start-1 h-8 w-8 justify-self-end sm:col-start-3"
                >
                  <Kryss />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <details className="group border-t border-[var(--m-line)]">
        <summary className="flex min-h-[58px] cursor-pointer list-none items-center justify-between gap-3 px-6 [&::-webkit-details-marker]:hidden">
          <span className="m-oga-utan">Grundregler · {base.length}</span>
          <Pil />
        </summary>
        <ol className="list-decimal space-y-2 px-6 pb-5 pl-11 text-[14.5px] marker:text-[var(--m-muted)]">
          {base.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ol>
      </details>

      {craft.length ? (
        <details className="group border-t border-[var(--m-line)]">
          <summary className="flex min-h-[58px] cursor-pointer list-none items-center justify-between gap-3 px-6 [&::-webkit-details-marker]:hidden">
            <span className="m-oga-utan">Från Craft · {craft.length}</span>
            <Pil />
          </summary>
          <ul className="space-y-2 px-6 pb-5 text-[14.5px]">
            {craft.map((r) => (
              <li key={r} className="flex gap-2.5">
                <span aria-hidden className="text-[var(--m-muted)]">
                  –
                </span>
                {r}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Kort>
  );
}
