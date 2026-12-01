"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { MejlLage } from "@/lib/poc/klubbmejl";

/** Varför det inte går att skicka just nu, eller tom text när det går. */
export const mejlHinder = (lage: MejlLage) => (!lage.installt ? "Mejltjänsten är inte inställd." : !lage.pa && !lage.prov ? "Utskicket är inte påslaget." : "");

/** Raden under knappen: varför den är avstängd, eller vart ett prov går. Inga adresser skrivs ut. */
export function MejlRad({ lage }: { lage: MejlLage }) {
  const hinder = mejlHinder(lage);
  if (!hinder && !lage.prov) return null;
  return (
    <p className="text-[12.5px] text-[var(--nw-muted)]" title={hinder && lage.saknas.length ? `Saknas: ${lage.saknas.join(", ")}` : undefined}>
      {hinder || "Provutskick till den inställda provadressen"}
    </p>
  );
}

type Svar = { skickade?: number; misslyckade?: number; kvar?: number; error?: string };

/** Så många mejl per anrop, så att sidan kan visa hur långt det har gått. */
const PER_ANROP = 5;

const klubbar = (n: number) => `${n} ${n === 1 ? "klubb" : "klubbar"}`;

/**
 * "Skicka till alla klubbar" för en design: en bekräftelse med antalet, sedan några mejl per anrop tills inga är kvar.
 * `antal` är utkasten som får mejl nu (de som väntar och har en adress; som prov bara några), `saknarAdress` de som
 * hoppas över.
 */
export function SendMail({ designId, antal, saknarAdress, lage }: { designId: string; antal: number; saknarAdress: number; lage: MejlLage }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const hinder = mejlHinder(lage);
  if (!antal && !message) return null;

  const run = async () => {
    setAsking(false);
    setMessage(null);
    setProgress({ done: 0, total: antal });
    let done = 0;
    let left = antal;
    try {
      // Varje anrop skickar några mejl och säger hur många som är kvar. Utan ett enda skickat mejl är det ingen idé att fortsätta.
      for (;;) {
        const res = await fetch("/api/v1/craft/innehall/skicka", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId, max: PER_ANROP }) });
        const json = (await res.json().catch(() => ({}))) as Svar;
        if (!res.ok) throw new Error(json.error ?? "Mejlen gick inte att skicka.");
        done += json.skickade ?? 0;
        left = lage.prov ? antal - done : (json.kvar ?? 0);
        setProgress({ done, total: Math.max(antal, done) });
        if (!json.kvar || !json.skickade) break;
      }
      const ord = lage.prov ? (done === 1 ? "prov skickat" : "prov skickade") : done === 1 ? "klubb har fått mejlet" : "klubbar har fått mejlet";
      setMessage({ text: `${done} ${ord}.${left > 0 ? ` ${left} gick inte att skicka – försök igen om en stund.` : ""}`, error: left > 0 });
    } catch (e) {
      setMessage({ text: `${done ? `${klubbar(done)} hann få mejlet. ` : ""}${e instanceof Error ? e.message : "Mejlen gick inte att skicka."}`, error: true });
    } finally {
      setProgress(null);
      router.refresh();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {progress ? (
        <p role="status" className="text-[13px] text-[var(--nw-muted)]">
          Skickar… {progress.done} av {progress.total}
        </p>
      ) : asking ? (
        <div className="flex max-w-[560px] flex-col gap-2 rounded-[22px] border border-[var(--nw-line)] p-3 sm:p-4">
          <p className="text-[14px] font-medium text-[var(--nw-ink)]">{lage.prov ? `Skicka prov för ${klubbar(antal)} till provadressen?` : `Skicka till ${klubbar(antal)}?`}</p>
          {saknarAdress ? <p className="text-[13px] text-[var(--nw-muted)]">{saknarAdress} saknar adress och hoppas över.</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={run} className="nw-btn">
              {lage.prov ? "Skicka prov" : "Skicka"}
            </button>
            <button type="button" onClick={() => setAsking(false)} className="nw-btn nw-btn-ghost">
              Avbryt
            </button>
          </div>
        </div>
      ) : antal ? (
        <>
          <button type="button" disabled={!!hinder} onClick={() => setAsking(true)} className="nw-btn nw-btn-ghost self-start disabled:opacity-50">
            {lage.prov ? "Skicka prov för designen" : "Skicka till alla klubbar"}
          </button>
          <MejlRad lage={lage} />
        </>
      ) : null}
      {message ? (
        <p role="status" className={`text-[13px] ${message.error ? "text-[#9B1C1C]" : "text-[#1E6B34]"}`}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
