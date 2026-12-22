"use client";

import { useState } from "react";
import type { Omfang, Plan } from "@/lib/radering";

const n = (v: number, en: string, flera: string) => `${v.toLocaleString("sv-SE")} ${v === 1 ? en : flera}`;

/** Vad som tas bort, och meningarna om vad som står kvar. Samma text i torrkörningen och efteråt. */
function redovisa(plan: Plan, omfang: Omfang): { tas: string[]; kvar: string } {
  const a = plan.allt;
  const tas = [
    plan.design ? "designen" : null,
    a?.designer ? n(a.designer, "design", "designer") : null,
    // För en design och en klubb står produkterna, utkasten och bilderna alltid med, också när de är noll.
    (!a && omfang.typ !== "material") || plan.produkter ? n(plan.produkter, "produkt", "produkter") : null,
    !a || plan.utkast ? n(plan.utkast, "materialutkast", "materialutkast") : null,
    !a || plan.bilder ? n(plan.bilder, "AI-bild", "AI-bilder") : null,
    plan.halsdukar ? n(plan.halsdukar, "sparad halsduk", "sparade halsdukar") : null,
    plan.halsduksdesigner ? n(plan.halsduksdesigner, "design av en halsduk", "designer av halsdukar") : null,
    plan.saljmaterial ? n(plan.saljmaterial, "säljmaterial", "säljmaterial") : null,
    plan.forslag ? n(plan.forslag, "förslag", "förslag") : null,
    plan.nyaKunder ? n(plan.nyaKunder, "ny kund", "nya kunder") : null,
    plan.mallbilder ? n(plan.mallbilder, "bild ur bildmallarna", "bilder ur bildmallarna") : null,
    plan.mallkorningar ? n(plan.mallkorningar, "körning av bildmallarna", "körningar av bildmallarna") : null,
    a?.wordmarks ? n(a.wordmarks, "wordmark", "wordmarks") : null,
    a?.bildmallar ? n(a.bildmallar, "bildmall", "bildmallar") : null,
    a?.egna ? n(a.egna, "egen produkt", "egna produkter") : null,
    a?.kategorier ? n(a.kategorier, "produktkategori", "produktkategorier") : null,
    a?.forslag ? n(a.forslag, "förslag", "förslag") : null,
    a?.nyaKunder ? n(a.nyaKunder, "ny kund", "nya kunder") : null,
    a?.uppgifter ? "säljmaterialets kontakt och villkor" : null,
    a?.planer ? n(a.planer, "säsongsplan", "säsongsplaner") : null,
    a?.exporter ? n(a.exporter, "export", "exporter") : null,
    a?.filer ? n(a.filer, "fil", "filer") : null,
  ];
  const kvar = [
    plan.kvar.iOrder ? n(plan.kvar.iOrder, "produkt i en order", "produkter i ordrar") : null,
    plan.kvar.hosNewWave ? n(plan.kvar.hosNewWave, "produkt hos New Wave", "produkter hos New Wave") : null,
    a?.kvar.designer ? n(a.kvar.designer, "design som de är gjorda med", "designer som de är gjorda med") : null,
    a?.kvar.wordmarks ? n(a.kvar.wordmarks, "wordmark som används", "wordmarks som används") : null,
    a?.kvar.regler ? n(a.kvar.regler, "teknikregel", "teknikregler") : null,
    plan.kvar.halsduksdesigner ? n(plan.kvar.halsduksdesigner, "design som används i ett förslag", "designer som används i förslag") : null,
  ];
  const med = kvar.filter((x) => x !== null);
  return {
    tas: tas.filter((x) => x !== null),
    kvar: `${med.length ? ` Står kvar: ${med.join(", ")}.` : ""}${plan.kvar.forslag ? ` Designen används i ${n(plan.kvar.forslag, "förslag", "förslag")} och står kvar.` : ""}${plan.kvar.exporter ? ` Det kan finnas med i ${n(plan.kvar.exporter, "färdig export, som", "färdiga exporter, som")} tas bort av sig själv${plan.kvar.exporter === 1 ? "" : "a"} efter några dagar.` : ""}`,
  };
}

/**
 * Radering med torrkörning (leverantörssvaret 5.3.8): knappen frågar först vad som skulle tas bort, visar det, och
 * raderar först på det andra klicket.
 */
export function Radera({ omfang, etikett, bekrafta, onKlar }: { omfang: Omfang; etikett: string; /** Texten som ska skrivas innan det går att radera (bolagets namn, när allt raderas). */ bekrafta?: string; onKlar?: (p: Plan) => void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [fel, setFel] = useState<string | null>(null);
  const [klar, setKlar] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [skrivet, setSkrivet] = useState("");
  const anrop = async (torr: boolean) => {
    setBusy(true);
    setFel(null);
    try {
      const r = await fetch("/api/v1/craft/radera", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ omfang, torr, ...(bekrafta ? { bekraftelse: skrivet } : {}) }) });
      const j = (await r.json().catch(() => null)) as { plan?: Plan; error?: string } | null;
      if (!r.ok || !j?.plan) throw new Error(j?.error ?? "Det gick inte.");
      if (torr) setPlan(j.plan);
      else {
        setPlan(null);
        const { tas, kvar } = redovisa(j.plan, omfang);
        setKlar(`Raderat: ${tas.join(", ")}.${kvar}`);
        onKlar?.(j.plan);
      }
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Det gick inte.");
    } finally {
      setBusy(false);
    }
  };
  const { tas, kvar } = plan ? redovisa(plan, omfang) : { tas: [], kvar: "" };
  const tomt = plan && !plan.produkter && !plan.utkast && !plan.bilder && !plan.saljmaterial && !plan.forslag && !plan.nyaKunder && !plan.mallbilder && !plan.mallkorningar && !plan.design && !plan.halsdukar && !plan.halsduksdesigner && !(plan.allt && tas.length);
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
                Tas bort: {tas.join(", ")}. Det går inte att ångra.
              </>
            )}
            {kvar}
          </p>
          {bekrafta && !tomt ? (
            <input className="m-in" value={skrivet} onChange={(e) => setSkrivet(e.target.value)} placeholder={`Skriv ${bekrafta} för att bekräfta`} aria-label={`Skriv ${bekrafta} för att bekräfta`} autoComplete="off" />
          ) : null}
          <div className="flex gap-2">
            {!tomt ? (
              <button type="button" className="m-knapp m-liten bg-[var(--m-danger)]" disabled={busy || Boolean(bekrafta && skrivet.trim().toLowerCase() !== bekrafta.toLowerCase())} onClick={() => anrop(false)} data-radera-ja>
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
