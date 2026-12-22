"use client";

import { useEffect, useRef, useState } from "react";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import type { AnropsRad, AnropsUrval } from "@/lib/nwg/anropslogg";

type Svar = { rader: AnropsRad[]; antal: number; fel: number; dagar: number };

const URVAL: [AnropsUrval, string][] = [
  ["alla", "Alla"],
  ["skrivande", "Ändringar"],
  ["fel", "Fel"],
];
const tid = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Stockholm" });
const MAL: Record<AnropsRad["mal"], string> = { api: "", token: "Inloggning ", bild: "Bild " };

/** Loggen över anropen till New Wave, med filter, sökning och nedladdning. En rad öppnas för korrelations-id och fel. */
export function Anropslogg({ start }: { start: Svar }) {
  const [urval, setUrval] = useState<AnropsUrval>("alla");
  const [sok, setSok] = useState("");
  const [svar, setSvar] = useState(start);
  const [vantar, setVantar] = useState(false);
  const [fel, setFel] = useState(false);
  const forst = useRef(true);
  // Ett nytt anrop, t.ex. efter en avstämning på samma sida, hämtar listan på nytt.
  const nyast = start.rader[0]?.id;
  const fraga = (mer?: Record<string, string>) => `/api/v1/craft/nwg/anrop?${new URLSearchParams({ urval, ...(sok.trim() ? { sok: sok.trim() } : {}), ...mer })}`;

  useEffect(() => {
    if (forst.current) {
      forst.current = false;
      return;
    }
    const avbryt = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/v1/craft/nwg/anrop?${new URLSearchParams({ urval, ...(sok.trim() ? { sok: sok.trim() } : {}) })}`, { signal: avbryt.signal });
        setFel(!r.ok);
        if (r.ok) setSvar((await r.json()) as Svar);
      } catch {
        if (!avbryt.signal.aborted) setFel(true);
      }
    }, 250);
    return () => {
      clearTimeout(t);
      avbryt.abort();
    };
  }, [urval, sok, nyast]);

  const fler = async () => {
    setVantar(true);
    try {
      const r = await fetch(fraga({ fore: svar.rader[svar.rader.length - 1].id }));
      if (!r.ok) throw new Error();
      const n = (await r.json()) as Svar;
      setSvar((s) => ({ ...s, rader: [...s.rader, ...n.rader] }));
    } catch {
      setFel(true);
    } finally {
      setVantar(false);
    }
  };

  return (
    <Kort
      rubrik="Anrop till New Wave"
      slut={
        <span className="flex items-center gap-2">
          <a className="m-knapp-tyst m-liten" href={fraga({ format: "csv" })} download>
            CSV
          </a>
          <a className="m-knapp-tyst m-liten" href={fraga({ format: "json" })} download>
            JSON
          </a>
        </span>
      }
    >
      <div className="m-verktyg justify-between px-6 pb-4" data-anropslogg>
        <div className="m-filter" role="group" aria-label="Anrop">
          {URVAL.map(([id, namn]) => (
            <button key={id} type="button" aria-pressed={urval === id} onClick={() => setUrval(id)}>
              {namn}
            </button>
          ))}
        </div>
        <label className="m-sok">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          <input value={sok} onChange={(e) => setSok(e.target.value)} placeholder="Sök väg, kod, id eller namn" aria-label="Sök bland anropen" />
        </label>
      </div>
      {svar.rader.length ? (
        <ul>
          {svar.rader.map((r) => {
            const illa = r.status === null || r.status >= 400;
            return (
              <li key={r.id} className="border-t border-[var(--m-line)]">
                <details>
                  <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-6 py-3 hover:bg-[var(--m-hov)] sm:grid-cols-[130px_minmax(0,1fr)_64px_72px]">
                    <span className="m-dam order-3 text-[13px] tabular-nums sm:order-none">{tid(r.at)}</span>
                    <span className="order-1 min-w-0 truncate font-[family-name:var(--m-mono)] text-[12.5px] sm:order-none">
                      {MAL[r.mal]}
                      {r.metod} {r.vag}
                    </span>
                    <span className={`m-marke order-2 justify-self-end sm:order-none sm:justify-self-start ${illa ? "m-rod" : "m-gron"}`}>{r.status ?? "–"}</span>
                    <span className="m-dam order-4 text-right text-[13px] tabular-nums sm:order-none">{r.ms.toLocaleString("sv-SE")} ms</span>
                  </summary>
                  <dl className="m-uppgifter px-6 pb-4 text-[13.5px]">
                    {(
                      [
                        ["Väg", r.vag],
                        ["Startat av", [r.vem, r.anledning].filter(Boolean).join(" · ")],
                        ["Produkt", r.clubProductId],
                        ["Korrelations-id", r.korrelation],
                        ["Fel", r.fel],
                      ] as const
                    )
                      .filter(([, v]) => v)
                      .map(([k, v]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd className="[overflow-wrap:anywhere]">{v}</dd>
                        </div>
                      ))}
                  </dl>
                </details>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-tomt">{start.antal ? "Inga anrop med det urvalet." : "Inga anrop än."}</p>
      )}
      {fel ? <p className="m-fel px-6 pb-4">Loggen gick inte att läsa. Försök igen.</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--m-line)] px-6 py-4">
        <span className="m-dam text-[13px]">
          {svar.antal.toLocaleString("sv-SE")} anrop{svar.fel ? `, ${svar.fel.toLocaleString("sv-SE")} med fel` : ""} · sparas i {svar.dagar} dagar
        </span>
        {svar.rader.length < svar.antal && svar.rader.length ? (
          <button type="button" className="m-knapp-tyst m-liten" disabled={vantar} onClick={() => void fler()}>
            {vantar ? "Hämtar…" : "Visa fler"}
          </button>
        ) : null}
      </div>
    </Kort>
  );
}
