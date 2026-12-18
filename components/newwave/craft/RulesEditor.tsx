"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { CATEGORIES, NW_CATALOG } from "@/lib/newwave/catalog";
import type { CraftRules } from "@/lib/newwave/craftState";
import { Kryss } from "@/components/newwave/mall/Ruta";
import { Fold } from "./Fold";
import { Toast } from "./SearchBox";

const IDEAS = [
  "Inga politiska eller religiösa budskap.",
  "Barn visas aldrig med namn eller ansikte i närbild.",
  "Sponsorlogotyper bara där sponsoravtalet tillåter.",
  "Priser och erbjudanden ska alltid stämma med Intersports butik.",
];

export function RulesEditor({ initial, clubs }: { initial: CraftRules; clubs: number }) {
  const router = useRouter();
  const [rules, setRules] = useState(initial.rules);
  const [products, setProducts] = useState(initial.products);
  const [minScore, setMinScore] = useState(initial.minScore);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [ideas, setIdeas] = useState(false);
  const closeToast = useCallback(() => setToast(null), []);

  const unused = IDEAS.filter((x) => !rules.includes(x));
  const catalog = NW_CATALOG.filter((p) => p.kind !== "booth");
  const dirty =
    JSON.stringify({ rules, products: [...products].sort(), minScore }) !==
    JSON.stringify({
      rules: initial.rules,
      products: [...initial.products].sort(),
      minScore: initial.minScore,
    });

  async function save(body: unknown, msg: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/newwave/craft/rules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Kunde inte spara");
      setRules(json.rules.rules);
      setProducts(json.rules.products);
      setMinScore(json.rules.minScore);
      setToast(msg);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte spara");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-[14px]">
      <Fold title="Regler för alla klubbagenter" summary={`${rules.filter((r) => r.trim()).length} regler · ${clubs} klubbar`}>
        <ol className="grid gap-2">
          {rules.map((r, i) => (
            <li key={i} className="flex items-start gap-2.5">
              <span className="m-num mt-3 w-5 shrink-0 text-right font-[family-name:var(--m-mono)] text-[12px] text-[var(--m-muted)]">{i + 1}</span>
              <textarea
                value={r}
                rows={1}
                maxLength={240}
                onChange={(e) => setRules(rules.map((x, j) => (j === i ? e.target.value : x)))}
                aria-label={`Regel ${i + 1}`}
                className="m-in min-w-0 flex-1 resize-none py-2.5 [field-sizing:content]"
              />
              <button type="button" onClick={() => setRules(rules.filter((_, j) => j !== i))} aria-label={`Ta bort regel ${i + 1}`} className="m-rund m-kryss mt-1">
                <Kryss />
              </button>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 pl-[30px]">
          <button type="button" onClick={() => setRules([...rules, ""])} disabled={rules.length >= 20} className="m-knapp-tyst m-liten">
            + Ny regel
          </button>
          {unused.length ? (
            <button type="button" aria-expanded={ideas} onClick={() => setIdeas((v) => !v)} className="m-lank text-[var(--m-muted)]">
              {ideas ? "Dölj förslag" : `Förslag (${unused.length})`}
            </button>
          ) : null}
        </div>
        {ideas && unused.length ? (
          <div className="m-val m-upp mt-3 pl-[30px]">
            {unused.map((x) => (
              <button key={x} type="button" onClick={() => setRules([...rules, x])} className="h-auto min-h-9 max-w-full py-2 text-left">
                <span className="min-w-0 [overflow-wrap:anywhere]">+ {x}</span>
              </button>
            ))}
          </div>
        ) : null}
      </Fold>

      <Fold title="Sortiment" summary={`${products.length} av ${catalog.length} produkter`}>
        <div className="grid gap-6">
          {CATEGORIES.filter((c) => catalog.some((p) => p.category === c)).map((c) => {
            const inCat = catalog.filter((p) => p.category === c);
            const all = inCat.every((p) => products.includes(p.id));
            return (
              <div key={c}>
                <div className="flex items-center justify-between gap-2">
                  <p className="m-oga-utan">{c}</p>
                  <button
                    type="button"
                    onClick={() => setProducts(all ? products.filter((id) => !inCat.some((p) => p.id === id)) : [...new Set([...products, ...inCat.map((p) => p.id)])])}
                    className="m-lank text-[var(--m-muted)]"
                  >
                    {all ? "Stäng av alla" : "Tillåt alla"}
                  </button>
                </div>
                <ul className="mt-3 grid grid-cols-2 gap-2.5 min-[480px]:grid-cols-3 sm:grid-cols-5 lg:grid-cols-7">
                  {inCat.map((p) => {
                    const on = products.includes(p.id);
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => setProducts(on ? products.filter((x) => x !== p.id) : [...products, p.id])}
                          aria-pressed={on}
                          className={`w-full rounded-[var(--m-r-sm)] p-1.5 text-left transition-[box-shadow,opacity] ${on ? "shadow-[inset_0_0_0_1px_var(--m-line)] hover:shadow-[inset_0_0_0_1px_var(--m-line-2)]" : "opacity-45 grayscale shadow-[inset_0_0_0_1px_var(--m-line)]"}`}
                        >
                          <span className="m-bild aspect-square">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={p.photo} alt="" loading="lazy" className="absolute inset-0" />
                          </span>
                          <span className="mt-1.5 flex items-center justify-between gap-1.5 px-1 pb-0.5">
                            <span className="truncate text-[12.5px] font-semibold">{p.name}</span>
                            <span className={`h-[18px] w-[30px] shrink-0 rounded-full p-[3px] transition-colors ${on ? "bg-[var(--m-accent)]" : "bg-[var(--m-line-2)]"}`} aria-hidden>
                              <span className={`block h-3 w-3 rounded-full bg-[var(--m-surface)] transition-transform ${on ? "translate-x-3" : ""}`} />
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </Fold>

      <Fold title="Granskning" summary={`Lägsta betyg ${minScore}`}>
        <div className="m-filter" role="group" aria-label="Lägsta betyg">
          {[6, 7, 8, 9].map((t) => (
            <button key={t} type="button" onClick={() => setMinScore(t)} aria-pressed={minScore === t} className="m-num">
              Från {t}
            </button>
          ))}
        </div>
      </Fold>

      <button type="button" disabled={busy} onClick={() => save({ reset: true }, "Standardregler återställda")} className="m-lank mt-1 justify-self-start px-1 font-medium text-[var(--m-muted)]">
        Återställ standardreglerna
      </button>

      {dirty || error ? (
        <div className="m-kort m-upp sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 p-2.5 pl-6 shadow-[inset_0_0_0_1px_var(--m-line),0_24px_50px_-24px_var(--m-djup)]">
          <p className="min-w-0 text-[14px]">{error ? <span className="m-fel">{error}</span> : <span className="text-[var(--m-muted)]">Osparade ändringar</span>}</p>
          <div className="flex flex-wrap gap-2">
            {dirty ? (
              <button
                type="button"
                onClick={() => {
                  setRules(initial.rules);
                  setProducts(initial.products);
                  setMinScore(initial.minScore);
                }}
                className="m-knapp-tyst"
              >
                Ångra
              </button>
            ) : null}
            <button
              type="button"
              disabled={!dirty || busy}
              onClick={() =>
                save(
                  {
                    rules: rules.map((r) => r.trim()).filter(Boolean),
                    products,
                    minScore,
                  },
                  "Reglerna gäller nu alla klubbagenter",
                )
              }
              className="m-knapp"
            >
              {busy ? "Sparar…" : "Spara regler"}
            </button>
          </div>
        </div>
      ) : null}
      <Toast message={toast} onClose={closeToast} />
    </div>
  );
}
