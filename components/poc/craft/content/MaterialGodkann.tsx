"use client";

/* eslint-disable @next/next/no-img-element -- bildformaten ritas per klubb av sajten själv */
import { useState, useTransition } from "react";
import { AiMarke } from "@/components/newwave/AiMarke";
import { AI_ETIKETT_KOMPOSIT } from "@/lib/ai/etikett";
import type { Markning } from "@/lib/ai/lage";

export type MaterialFormat = { format: string; namn: string; matt?: string; url: string; bild: boolean; kvot?: string; ai?: boolean };

/**
 * Klubbens material, format för format (krav 8.4): förhandsbilden, brytaren som godkänner formatet och nedladdningen.
 * Dela ger en länk som gäller i 30 dagar och bara visar det godkända.
 */
export function MaterialGodkann({ id, format, godkanda: start, markning }: { id: string; format: MaterialFormat[]; godkanda: string[]; markning: Markning }) {
  const [godkanda, setGodkanda] = useState(() => new Set(start));
  const [fel, setFel] = useState<string | null>(null);
  const [lank, setLank] = useState<string | null>(null);
  const [kopierad, setKopierad] = useState(false);
  const [vantar, startar] = useTransition();

  const vaxla = (f: string) =>
    startar(async () => {
      setFel(null);
      const ny = !godkanda.has(f);
      const res = await fetch(`/api/v1/craft/innehall/${id}/godkann`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ format: f, godkand: ny }) });
      const svar = (await res.json().catch(() => null)) as { godkanda?: Record<string, string>; error?: string } | null;
      if (!res.ok || !svar?.godkanda) return setFel(svar?.error ?? "Det gick inte att spara.");
      setGodkanda(new Set(Object.keys(svar.godkanda)));
      setLank(null);
    });

  const dela = () =>
    startar(async () => {
      setFel(null);
      const res = await fetch(`/api/v1/craft/innehall/${id}/dela`, { method: "POST" });
      const svar = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !svar?.url) return setFel(svar?.error ?? "Det gick inte att skapa länken.");
      setLank(svar.url);
    });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-oga-utan">Material · {godkanda.size} av {format.length} godkända</h3>
        <button type="button" className="m-knapp m-liten" disabled={vantar || !godkanda.size} onClick={dela}>
          Dela med klubben
        </button>
      </div>
      {lank ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] px-4 py-3">
          <span className="min-w-0 flex-1 truncate text-[13.5px]">{lank}</span>
          <button type="button" className="m-knapp-tyst m-liten" onClick={() => void navigator.clipboard.writeText(lank).then(() => setKopierad(true))}>
            {kopierad ? "Kopierad" : "Kopiera"}
          </button>
          <a href={lank} target="_blank" rel="noopener" className="m-knapp-tyst m-liten">
            Öppna
          </a>
        </div>
      ) : null}
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {format.map((f) => {
          const pa = godkanda.has(f.format);
          return (
            <li key={f.format} className="grid min-w-0 content-start gap-2">
              <a href={f.url} target="_blank" rel="noreferrer" className={`m-bild ${f.bild ? "" : "grid place-items-center"} ${f.kvot ?? "aspect-square"} bg-[var(--m-tint)] shadow-[inset_0_0_0_1px_var(--m-line)]`}>
                {f.bild ? <img src={f.url} alt={f.namn} loading="lazy" /> : <span className="m-oga-utan">{f.namn}</span>}
                {f.ai ? <AiMarke m={markning} text={AI_ETIKETT_KOMPOSIT} /> : null}
              </a>
              {f.ai ? <AiMarke m={markning} plats="under" text={AI_ETIKETT_KOMPOSIT} /> : null}
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-semibold">{f.namn}</span>
                  {f.matt ? <span className="m-dam text-[12px]">{f.matt}</span> : null}
                </span>
                <button type="button" role="switch" aria-checked={pa} aria-label={`Godkänn ${f.namn}`} className="m-brytare" disabled={vantar} onClick={() => vaxla(f.format)} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
