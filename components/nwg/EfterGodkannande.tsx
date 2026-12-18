"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { NwgAtgarder } from "./NwgAtgarder";
import { nwgStatus, type NwgSummor, type NwgTillatet } from "./summor";

type Lage = { forberedda: number; anmarkningar: number; fel: number; kvar: number; klar: boolean; error?: string };
type Stil = { status: "förberedd" | "anmärkning" | "fel" | "uppladdad" };
type HosNw = { summor: NwgSummor; tillatet: NwgTillatet };

/**
 * Efter godkännandet: produkterna på New Waves blankplagg förbereds – tryckfil i exakt storlek, placeringsbild,
 * produktbild – och kontrolleras, design för design. Sidan driver på medan den är öppen; stängs den tar serverns kö
 * resten (lib/nwg/ko.ts). Läget läses ur det som faktiskt är förberett, vem som än gjorde det.
 *
 * När allt är förberett visas läget hos New Wave och knapparna dit: kontrollera, ladda upp, stäng av. Vilka som finns
 * avgör servern (NWG_SEND). Visar inget för designer utan New Waves plagg.
 */
export function EfterGodkannande({ designIds }: { designIds: string[] }) {
  const [lage, setLage] = useState<Lage | null>(null);
  const [nw, setNw] = useState<HosNw | null>(null);
  const key = designIds.join(",");

  useEffect(() => {
    if (!key) return;
    // Varje start av effekten kör för sig och stoppas när den städas bort: att köra två gånger gör inget, förberedelsen tål det.
    let stop = false;
    const ids = key.split(",");
    /** Det som är förberett för designerna just nu. */
    const las = async (kvar: number, klar: boolean, error?: string) => {
      const alla: Stil[] = [];
      for (const designId of ids) {
        const res = await fetch(`/api/v1/craft/nwg/forbered?designId=${encodeURIComponent(designId)}`).catch(() => null);
        const json = (await res?.json().catch(() => null)) as { stilar?: Stil[] } | null;
        alla.push(...(json?.stilar ?? []));
      }
      const n = (s: Stil["status"]) => alla.filter((x) => x.status === s).length;
      if (!stop) setLage({ forberedda: n("förberedd") + n("uppladdad"), anmarkningar: n("anmärkning"), fel: n("fel"), kvar, klar, ...(error ? { error } : {}) });
      if (!klar) return;
      // Läget hos New Wave, och vad som går att göra där.
      const res = await fetch(`/api/v1/craft/nwg/newwave?design=${encodeURIComponent(key)}`).catch(() => null);
      const json = (await res?.json().catch(() => null)) as { summor?: NwgSummor; lage?: NwgTillatet } | null;
      if (!stop && json?.summor && json.lage) setNw({ summor: json.summor, tillatet: json.lage });
    };
    (async () => {
      for (const designId of ids) {
        for (let varv = 0, kvar = 1; kvar > 0 && varv < 600 && !stop; varv++) {
          const res = await fetch("/api/v1/craft/nwg/forbered", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId, max: 6 }) }).catch(() => null);
          const json = (await res?.json().catch(() => null)) as { gjorda: number; kvar: number; error?: string } | null;
          if (!res?.ok || !json) return las(0, true, json?.error ?? "Förberedelsen stannade. Serverns kö tar resten.");
          kvar = json.gjorda ? json.kvar : 0;
          await las(kvar, false);
        }
      }
      await las(0, true);
    })();
    return () => {
      stop = true;
    };
  }, [key]);

  const antal = lage ? lage.forberedda + lage.anmarkningar + lage.fel : 0;
  if (!lage || (!antal && !lage.kvar && !lage.error)) return null;
  const avvikande = lage.anmarkningar + lage.fel;
  const status = nw ? nwgStatus(nw.summor) : "";
  const lageHosNw = nw ? (nw.tillatet.skickar ? { klass: "m-bla", text: "Uppladdning på" } : nw.tillatet.kontrollerar ? { klass: "m-gra", text: "Bara kontroll hos New Wave" } : { klass: "m-gra", text: "Uppladdningen är inte påslagen" }) : null;
  return (
    <section className={`m-kort m-upp grid gap-3 px-6 py-5 ${lage.klar ? "" : "m-vanta"}`} role="status">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="m-rubrik2">
          {lage.klar ? `${lage.forberedda} ${lage.forberedda === 1 ? "produkt är förberedd" : "produkter är förberedda"} för New Wave` : `Förbereder för New Wave… ${antal} klara${lage.kvar ? `, ${lage.kvar} kvar` : ""}`}
        </p>
        {lageHosNw ? <span className={`m-marke ${lageHosNw.klass}`}>{lageHosNw.text}</span> : null}
      </div>
      {avvikande ? <p className="m-fel">{avvikande} {avvikande === 1 ? "produkt har en anmärkning och laddas inte upp." : "produkter har anmärkningar och laddas inte upp."}</p> : null}
      {lage.error ? <p className="m-fel">{lage.error}</p> : null}
      {status ? <p className="m-dam">{status}</p> : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {nw && lage.klar ? (
          <div className="empty:hidden">
            <NwgAtgarder designIds={designIds} summor={nw.summor} tillatet={nw.tillatet} onSummor={(summor) => setNw((v) => (v ? { ...v, summor } : v))} />
          </div>
        ) : null}
        <Link href={`/newwave/craft/integration?design=${encodeURIComponent(key)}`} className="m-lank underline underline-offset-4">
          Se produkterna och filerna
        </Link>
      </div>
    </section>
  );
}
