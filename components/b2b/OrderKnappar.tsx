"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import type { B2bStatus, Sparning } from "@/lib/b2b/order";
import { avbrytBestallning, godkannBestallning, nekaBestallning, sattLage, skickaBestallning } from "./actions";
import type { OrderFar } from "./OrderVy";
import { harSteg, satterLage } from "./steg";

type Resultat = { fel?: string; vantar?: string };

/** Lägena personalen kan sätta för hand. */
const LAGEN: [B2bStatus, string][] = [
  ["skickad", "Skickad"],
  ["behandlas", "Behandlas"],
  ["pa_vag", "På väg"],
  ["levererad", "Levererad"],
  ["avvikelse", "Avvikelse"],
  ["avbruten", "Avbruten"],
];

/**
 * Orderns knappar: godkänn eller skicka tillbaka, skicka, sätt läget, ändra och avbryt. Läget och personen avgör vilka som
 * visas. `tillNw` är falskt när ordern bara har egna produkter: den går inte till New Wave, utan läget sätts för hand.
 */
export function OrderKnappar({ id, sida, status, far, andraVag, sparning, referens, tillNw = true }: { id: string; sida: string; status: B2bStatus; far: OrderFar; andraVag: string; sparning: Sparning; referens?: string; tillNw?: boolean }) {
  const router = useRouter();
  const [vantar, start] = useTransition();
  const [besked, setBesked] = useState<Resultat | null>(null);
  const [skal, setSkal] = useState("");
  const [rutan, setRutan] = useState<"neka" | "avbryt" | "lage" | null>(null);
  const kor = (f: () => Promise<object>) =>
    start(async () => {
      const r = (await f()) as Resultat;
      setBesked(r.fel || r.vantar ? r : null);
      if (!r.fel) setRutan(null);
      router.refresh();
    });
  const vag = far.personal && far.order;
  const rattning = status === "nekad" || status === "avvikelse";
  const lage = satterLage(status, far);
  const meddelande = besked?.fel ? (
    <p role="alert" className="m-fel">
      {besked.fel}
    </p>
  ) : besked?.vantar ? (
    <p role="status" className="m-dam">
      {besked.vantar}
    </p>
  ) : null;
  if (!harSteg(status, far)) return meddelande;
  return (
    <div className="grid gap-2">
      {far.godkanna && status === "att_godkanna" ? (
        <>
          <button type="button" className="m-knapp m-bred" disabled={vantar} onClick={() => kor(() => godkannBestallning(id, sida))}>
            Godkänn ordern
          </button>
          <button type="button" className="m-knapp-tyst" disabled={vantar} onClick={() => setRutan("neka")}>
            Skicka tillbaka
          </button>
        </>
      ) : null}
      {far.andra ? (
        <a href={andraVag} className={rattning ? "m-knapp m-bred" : "m-knapp-tyst"}>
          {rattning ? "Rätta ordern" : "Ändra"}
        </a>
      ) : null}
      {vag && tillNw && (status === "bekraftad" || status === "avvikelse") ? (
        <button type="button" className={status === "bekraftad" ? "m-knapp m-bred" : "m-knapp-tyst"} disabled={vantar} onClick={() => kor(() => skickaBestallning(id, sida))}>
          {status === "avvikelse" ? "Skicka igen" : "Skicka till New Wave nu"}
        </button>
      ) : null}
      {lage ? (
        <button type="button" className={!tillNw && status === "bekraftad" ? "m-knapp m-bred" : "m-knapp-tyst"} disabled={vantar} onClick={() => setRutan("lage")}>
          Ändra läget
        </button>
      ) : null}
      {far.avbryt ? (
        <button type="button" className="m-knapp-tyst m-fara" disabled={vantar} onClick={() => setRutan("avbryt")}>
          Avbryt ordern
        </button>
      ) : null}
      {rutan ? null : meddelande}

      <Ruta oppen={rutan === "neka"} onStang={() => setRutan(null)} titel="Skicka tillbaka" last={vantar}>
        <div className="grid gap-4">
          <div className="m-falt">
            <label htmlFor="neka-skal">Vad ska rättas?</label>
            <textarea id="neka-skal" rows={3} value={skal} onChange={(e) => setSkal(e.target.value)} />
          </div>
          <button type="button" className="m-knapp m-bred" disabled={vantar || !skal.trim()} onClick={() => kor(() => nekaBestallning(id, skal, sida))}>
            Skicka tillbaka
          </button>
          {meddelande}
        </div>
      </Ruta>
      <Ruta oppen={rutan === "avbryt"} onStang={() => setRutan(null)} titel="Avbryt ordern" last={vantar}>
        <div className="grid gap-4">
          <div className="m-falt">
            <label htmlFor="avbryt-skal">Varför?</label>
            <input id="avbryt-skal" value={skal} onChange={(e) => setSkal(e.target.value)} autoComplete="off" />
          </div>
          <p className="m-dam">Det går inte att ångra.</p>
          <button type="button" className="m-knapp m-bred" disabled={vantar} onClick={() => kor(() => avbrytBestallning(id, skal, sida))}>
            Avbryt ordern
          </button>
          {meddelande}
        </div>
      </Ruta>
      <Ruta oppen={rutan === "lage"} onStang={() => setRutan(null)} titel="Orderns läge" last={vantar}>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const v = (k: string) => String(f.get(k) ?? "");
            kor(() => sattLage(id, { status: v("status"), text: v("text"), referens: v("referens"), transportor: v("transportor"), nummer: v("nummer"), lank: v("lank") }, sida));
          }}
        >
          <div className="m-falt">
            <label htmlFor="lage-status">Läge</label>
            <select id="lage-status" name="status" defaultValue={status === "bekraftad" ? "skickad" : status} className="m-in">
              {LAGEN.map(([s, namn]) => (
                <option key={s} value={s}>
                  {namn}
                </option>
              ))}
            </select>
          </div>
          <div className="m-falt">
            <label htmlFor="lage-ref">{tillNw ? "New Waves ordernummer" : "Producentens ordernummer"}</label>
            <input id="lage-ref" name="referens" defaultValue={referens} autoComplete="off" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="m-falt">
              <label htmlFor="lage-transportor">Transportör</label>
              <input id="lage-transportor" name="transportor" defaultValue={sparning.transportor} autoComplete="off" />
            </div>
            <div className="m-falt">
              <label htmlFor="lage-nummer">Kollinummer</label>
              <input id="lage-nummer" name="nummer" defaultValue={sparning.nummer} autoComplete="off" />
            </div>
          </div>
          <div className="m-falt">
            <label htmlFor="lage-lank">Spårningslänk</label>
            <input id="lage-lank" name="lank" type="url" defaultValue={sparning.lank} autoComplete="off" />
          </div>
          <div className="m-falt">
            <label htmlFor="lage-text">Meddelande</label>
            <input id="lage-text" name="text" autoComplete="off" />
          </div>
          <button type="submit" className="m-knapp m-bred" disabled={vantar}>
            {vantar ? "Sparar…" : "Spara"}
          </button>
          {meddelande}
        </form>
      </Ruta>
    </div>
  );
}
