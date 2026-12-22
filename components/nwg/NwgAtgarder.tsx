"use client";

import { useRouter } from "next/navigation";
import { useFar } from "@/components/newwave/Behorighet";
import { useEffect, useRef, useState } from "react";
import type { NwgSummor, NwgTillatet } from "./summor";

type Vad = "kontroll" | "uppladdning" | "av" | "pa";

const KNAPP: Record<Vad, { text: string; arbetar: string; fraga?: string; ja?: string }> = {
  kontroll: { text: "Kontrollera hos New Wave", arbetar: "Kontrollerar hos New Wave" },
  uppladdning: { text: "Ladda upp till New Wave", arbetar: "Laddar upp till New Wave", fraga: "Nya produkter laddas upp avstängda och syns inte hos Intersport förrän de slås på.", ja: "Ladda upp" },
  av: { text: "Stäng av hos New Wave", arbetar: "Stänger av hos New Wave", fraga: "Produkterna försvinner ur Intersports katalog.", ja: "Stäng av" },
  pa: { text: "Slå på hos New Wave", arbetar: "Slår på hos New Wave", fraga: "Produkterna blir säljbara hos Intersport direkt.", ja: "Slå på" },
};

/**
 * Knapparna mot New Wave för en kollektion (`designIds`) eller en produkt (`ids`): kontrollera, ladda upp, stäng av
 * och slå på. Vilka som visas följer läget och vad servern tillåter (NWG_SEND). En ny produkt laddas upp avstängd och
 * blir säljbar först när den slås på. Det som sparas hos New Wave, blir synligt eller försvinner hos Intersport
 * bekräftas med ett klick till. Efter en begäran driver sidan på kön tills allt är utfört; stängs den
 * tar serverns kö resten.
 */
export function NwgAtgarder({ designIds, ids, summor: start, tillatet, liten, uppdatera, onSummor }: { designIds?: string[]; ids?: string[]; summor: NwgSummor; tillatet: NwgTillatet; liten?: boolean; uppdatera?: boolean; onSummor?: (s: NwgSummor) => void }) {
  const router = useRouter();
  const far = useFar();
  // Medan något pågår här gäller läget ur svaren; annars det som sidan gav.
  const [lokal, setSummor] = useState<NwgSummor | null>(null);
  const summor = lokal ?? start;
  const [fraga, setFraga] = useState<Vad | null>(null);
  const [arbetar, setArbetar] = useState<Vad | null>(start.begarda ? "kontroll" : null);
  const [fel, setFel] = useState("");
  const lever = useRef(true);
  const urval = JSON.stringify({ designIds, ids });

  useEffect(() => {
    lever.current = true;
    return () => {
      lever.current = false;
    };
  }, []);
  const anropa = async (vad?: Vad | "avbryt") => {
    const res = await fetch("/api/v1/craft/nwg/newwave", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...JSON.parse(urval), ...(vad ? { vad } : {}) }) }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { summor?: NwgSummor; skal?: string; error?: string; begarda?: number } | null;
    if (!res?.ok || !json?.summor) throw new Error(json?.error ?? "Det gick inte att nå servern.");
    return json as { summor: NwgSummor; skal?: string; begarda?: number };
  };

  const kor = async (vad: Vad) => {
    setFraga(null);
    setFel("");
    setArbetar(vad);
    try {
      let svar = await anropa(vad);
      if (svar.skal) setFel(svar.skal);
      // Sidan driver på tills inget är begärt längre. Ett försök som väntar på sin tur lämnas åt serverns kö.
      for (let varv = 0; lever.current && svar.summor.begarda > 0 && varv < 400; varv++) {
        setSummor(svar.summor);
        onSummor?.(svar.summor);
        const fore = svar.summor.begarda;
        await new Promise((r) => setTimeout(r, 1200));
        svar = await anropa();
        if (svar.summor.begarda === fore && varv > 20) break;
      }
      if (!lever.current) return;
      setSummor(svar.summor);
      onSummor?.(svar.summor);
      if (uppdatera) router.refresh();
      // Sidan har fått det nya läget (genom `onSummor` eller omladdningen) och visar det härifrån.
      if (uppdatera || onSummor) setTimeout(() => lever.current && setSummor(null), uppdatera ? 4000 : 0);
    } catch (e) {
      if (lever.current) setFel(e instanceof Error ? e.message : "Något gick fel.");
    } finally {
      if (lever.current) setArbetar(null);
    }
  };

  // Det som inte är godkänt av New Wave med sitt nuvarande innehåll: också det de nekat, som kan ha rättats.
  const okontrollerade = summor.forberedda - summor.kontrollerade;
  const alla: Vad[] = [
    ...(tillatet.kontrollerar && okontrollerade > 0 ? (["kontroll"] as const) : []),
    ...(tillatet.skickar && summor.forberedda - summor.nekade + summor.andrade + summor.avstangdaAndrade > 0 ? (["uppladdning"] as const) : []),
    ...(tillatet.skickar && summor.uppladdade + summor.andrade > 0 ? (["av"] as const) : []),
    ...(tillatet.skickar && summor.avstangda > 0 ? (["pa"] as const) : []),
  ];
  // Skickar bolaget inget till New Wave går det som redan ligger där ändå att stänga av.
  const visas = far.hinder.newwave ? alla.filter((v) => v === "av") : alla;
  if (!far.publicera || (!visas.length && !arbetar && !fel)) return null;
  const knapp = liten ? "m-knapp-tyst m-liten min-h-8 px-3 text-[12.5px]" : "m-knapp-tyst m-liten";
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${liten ? "items-end" : "items-start"}`}>
      {arbetar ? (
        <p className="flex items-center gap-2 text-[13.5px] font-semibold" role="status">
          <span>
            {KNAPP[arbetar].arbetar}…{summor.begarda ? ` ${summor.begarda.toLocaleString("sv-SE")} kvar` : ""}
          </span>
          <button type="button" className="m-lank m-dam font-normal underline underline-offset-4" onClick={() => void anropa("avbryt").catch(() => null)}>
            Avbryt
          </button>
        </p>
      ) : fraga ? (
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13.5px]">
          <span>{KNAPP[fraga].fraga}</span>
          <button type="button" className={liten ? "m-knapp m-liten min-h-8 px-3 text-[12.5px]" : "m-knapp m-liten"} onClick={() => void kor(fraga)}>
            {KNAPP[fraga].ja}
          </button>
          <button type="button" className="m-lank m-dam font-normal underline underline-offset-4" onClick={() => setFraga(null)}>
            Avbryt
          </button>
        </p>
      ) : (
        <div className={`flex flex-wrap gap-2 ${liten ? "justify-end" : ""}`}>
          {visas.map((v) => (
            <button key={v} type="button" className={knapp} onClick={() => (KNAPP[v].fraga ? setFraga(v) : void kor(v))}>
              {liten ? KNAPP[v].text.replace(/ (hos|till) New Wave$/, "") : KNAPP[v].text}
            </button>
          ))}
        </div>
      )}
      {fel ? (
        <p role="alert" className="m-fel text-[12.5px]">
          {fel}
        </p>
      ) : null}
    </div>
  );
}
