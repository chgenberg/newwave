"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Info } from "@/components/poc/craft/Info";

type Lage = { forberedda: number; anmarkningar: number; fel: number; kvar: number; klar: boolean; error?: string };
type Stil = { status: "förberedd" | "anmärkning" | "fel" | "uppladdad" };

/**
 * Efter godkännandet: produkterna på New Waves blankplagg förbereds – tryckfil i exakt storlek, placeringsbild,
 * produktbild – och kontrolleras, design för design. Sidan driver på medan den är öppen; stängs den tar serverns kö
 * resten (lib/nwg/ko.ts). Läget läses ur det som faktiskt är förberett, vem som än gjorde det. Visar inget för designer
 * utan New Waves plagg.
 */
export function EfterGodkannande({ designIds }: { designIds: string[] }) {
  const [lage, setLage] = useState<Lage | null>(null);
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
  return (
    <div className="mt-4 rounded-2xl bg-white p-4 text-[14px]" role="status">
      <p className="flex items-center gap-2 font-semibold text-[var(--nw-ink)]">
        {lage.klar ? `${lage.forberedda} ${lage.forberedda === 1 ? "produkt är förberedd" : "produkter är förberedda"} för New Wave` : `Förbereder för New Wave… ${antal} klara${lage.kvar ? `, ${lage.kvar} kvar` : ""}`}
        <Info label="Om förberedelsen">Varje produkt får en tryckfil i exakt storlek, en placeringsbild och en produktbild, kontrollerade mot plaggets tryckytor. Inget skickas till New Wave förrän uppladdningen slås på.</Info>
      </p>
      {avvikande ? (
        <p className="mt-1.5 text-[13px] text-[#9B1C1C]">
          {avvikande} {avvikande === 1 ? "produkt har en anmärkning och laddas inte upp." : "produkter har anmärkningar och laddas inte upp."}
        </p>
      ) : null}
      {lage.error ? <p className="mt-1.5 text-[13px] text-[#9B1C1C]">{lage.error}</p> : null}
      <Link href="/newwave/craft/integration" className="mt-1.5 inline-block text-[13px] font-medium text-[var(--nw-ink)] underline underline-offset-4">
        Se filerna
      </Link>
    </div>
  );
}
