"use client";

import { useEffect, useState } from "react";
import type { HandelseRad } from "@/lib/handelser/logg";
import type { DesignAi } from "@/lib/historik/designAi";

const tid = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

/** Översikten "AI använt" (leverantörssvaret 5.6.2): ja eller nej, till vad, med vilken modell och hur mycket som är godkänt av en människa. */
function AiAnvant({ ai }: { ai: DesignAi }) {
  return (
    <section className="m-kort m-lista" data-ai-anvant={ai.anvand ? "ja" : "nej"}>
      <div className="m-list-huvud">
        <h3 className="m-rubrik2">AI använt</h3>
        <span className={`m-marke ${ai.anvand ? "m-lila" : ""}`}>{ai.anvand ? "Ja" : "Nej"}</span>
      </div>
      {ai.anvand ? (
        <ul>
          {ai.till.map((t) => (
            <li key={t.text} className="m-rad min-h-[52px] grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-2.5">
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold">{t.text}</span>
                  {t.antal > 1 ? <span className="m-antal">{t.antal}</span> : null}
                </span>
                <span className="m-dam block text-[12.5px] [overflow-wrap:anywhere]">{[t.modeller.join(", "), tid(t.senast)].filter(Boolean).join(" · ")}</span>
              </span>
              {t.godkanda ? <span className="m-marke m-gron">{t.godkanda >= t.antal ? "Godkänt" : `${t.godkanda} godkända`}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Designens händelselogg (leverantörssvaret 5.6): AI:n, de senaste händelserna, och hela loggen att ladda ner. */
export function Handelser({ designId }: { designId: string }) {
  const [rader, setRader] = useState<HandelseRad[] | null>(null);
  const [ai, setAi] = useState<DesignAi | null>(null);
  useEffect(() => {
    let av = false;
    void fetch(`/api/v1/craft/designs/${designId}/handelser`)
      .then((r) => (r.ok ? r.json() : { handelser: [] }))
      .then((j: { handelser?: HandelseRad[]; ai?: DesignAi | null }) => {
        if (av) return;
        setRader(j.handelser ?? []);
        setAi(j.ai ?? null);
      });
    return () => {
      av = true;
    };
  }, [designId]);
  const senaste = [...(rader ?? [])].reverse().slice(0, 25);
  return (
    <div className="mb-8 grid gap-3" data-handelser>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-oga-utan">Händelser</p>
        <span className="flex gap-2">
          <a className="m-knapp-tyst m-liten" href={`/api/v1/craft/designs/${designId}/handelser?format=csv`} download>
            CSV
          </a>
          <a className="m-knapp-tyst m-liten" href={`/api/v1/craft/designs/${designId}/handelser?format=json`} download>
            JSON
          </a>
          <a className="m-knapp-tyst m-liten" href={`/api/v1/craft/designs/${designId}/export`} data-export>
            Exportpaket
          </a>
        </span>
      </div>
      {ai ? <AiAnvant ai={ai} /> : null}
      {rader === null ? (
        <p className="m-dam m-vanta">Läser…</p>
      ) : senaste.length ? (
        <ul className="m-kort m-lista">
          {senaste.map((r) => (
            <li key={r.id} className="m-rad min-h-[52px] grid-cols-[92px_minmax(0,1fr)] gap-x-3 py-2.5">
              <span className="m-dam text-[12.5px] tabular-nums">{tid(r.at)}</span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold">{r.text}</span>
                  {r.ai ? <span className="m-marke m-lila">AI · {r.ai.modell}</span> : null}
                </span>
                <span className="m-dam block truncate text-[12.5px]">
                  {[r.vem, r.clubId].filter(Boolean).join(" · ")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-dam">Inga händelser än.</p>
      )}
    </div>
  );
}
