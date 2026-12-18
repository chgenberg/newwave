"use client";

import { useState } from "react";
import type { Omfang, Plan } from "@/lib/radering";

const n = (v: number, en: string, flera: string) => `${v.toLocaleString("sv-SE")} ${v === 1 ? en : flera}`;

/**
 * Radering med torrkörning (leverantörssvaret 5.3.8): knappen frågar först vad som skulle tas bort, visar det, och
 * raderar först på det andra klicket.
 */
export function Radera({ omfang, etikett, onKlar }: { omfang: Omfang; etikett: string; onKlar?: (p: Plan) => void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [fel, setFel] = useState<string | null>(null);
  const [klar, setKlar] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const anrop = async (torr: boolean) => {
    setBusy(true);
    setFel(null);
    try {
      const r = await fetch("/api/v1/craft/radera", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ omfang, torr }) });
      const j = (await r.json().catch(() => null)) as { plan?: Plan; error?: string } | null;
      if (!r.ok || !j?.plan) throw new Error(j?.error ?? "Det gick inte.");
      if (torr) setPlan(j.plan);
      else {
        setPlan(null);
        setKlar("Raderat.");
        onKlar?.(j.plan);
      }
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Det gick inte.");
    } finally {
      setBusy(false);
    }
  };
  const tomt = plan && !plan.produkter && !plan.utkast && !plan.bilder && !plan.design;
  return (
    <div className="grid gap-3" data-radera={omfang.typ}>
      {!plan ? (
        <button type="button" className="m-knapp-tyst m-bred m-fara" disabled={busy} onClick={() => anrop(true)}>
          {busy ? "Räknar…" : etikett}
        </button>
      ) : (
        <div className="grid gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-4 py-3.5 text-[13.5px] text-[var(--m-danger)]" role="alert">
          <p>
            {tomt ? (
              "Det finns inget att radera."
            ) : (
              <>
                Tas bort: {[plan.design ? "designen" : null, n(plan.produkter, "produkt", "produkter"), n(plan.utkast, "materialutkast", "materialutkast"), n(plan.bilder, "AI-bild", "AI-bilder")].filter(Boolean).join(", ")}. Det går inte att ångra.
              </>
            )}
            {plan.kvar.iOrder || plan.kvar.hosNewWave ? ` Står kvar: ${[plan.kvar.iOrder ? n(plan.kvar.iOrder, "produkt i en order", "produkter i ordrar") : null, plan.kvar.hosNewWave ? n(plan.kvar.hosNewWave, "produkt hos New Wave", "produkter hos New Wave") : null].filter(Boolean).join(", ")}.` : ""}
          </p>
          <div className="flex gap-2">
            {!tomt ? (
              <button type="button" className="m-knapp m-liten bg-[var(--m-danger)]" disabled={busy} onClick={() => anrop(false)} data-radera-ja>
                {busy ? "Raderar…" : "Radera"}
              </button>
            ) : null}
            <button type="button" className="m-knapp-tyst m-liten" disabled={busy} onClick={() => setPlan(null)}>
              Avbryt
            </button>
          </div>
        </div>
      )}
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      {klar ? (
        <p role="status" className="m-dam">
          {klar}
        </p>
      ) : null}
    </div>
  );
}
