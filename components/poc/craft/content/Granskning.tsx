"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AiMarke } from "@/components/newwave/AiMarke";
import { useFar } from "@/components/newwave/Behorighet";
import type { Markning } from "@/lib/ai/lage";
import type { MaterialRuta } from "@/lib/poc/materialVy";
import { aiOrd, MaterialBild } from "./MaterialGodkann";

export type GranskningRad = { id: string; klubb: string; ruta: MaterialRuta; /** Texterna i klartext: rubriken och texten. */ text?: [string, string][] };

const nyckel = (r: GranskningRad) => `${r.id}:${r.ruta.format}`;

/**
 * Materialet som väntar, för flera klubbar på en gång: allt på sidan är valt, det som inte är bra kryssas ur, och
 * resten godkänns med ett tryck. Då kommer nästa. `forAlla` är hur många som går att godkänna utan att ha visats.
 */
export function Granskning({ designId, visa, rader, kvar, forAlla, markning }: { designId: string; visa: string; rader: GranskningRad[]; kvar: number; forAlla: number; markning: Markning }) {
  const router = useRouter();
  const far = useFar();
  const [bort, setBort] = useState<Set<string>>(new Set());
  const [fel, setFel] = useState("");
  const [vantar, startar] = useTransition();
  const valda = rader.filter((r) => !bort.has(nyckel(r)));
  const skicka = (kropp: Record<string, unknown>) =>
    startar(async () => {
      setFel("");
      const res = await fetch("/api/v1/craft/innehall/godkann", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId, ...kropp }) });
      const svar = (await res.json().catch(() => null)) as { godkanda?: number; error?: string } | null;
      if (!res.ok) return setFel(svar?.error ?? "Det gick inte att spara.");
      if (!svar?.godkanda) setFel("Något har ändrats sedan sidan öppnades. Titta igen.");
      router.refresh();
    });
  const vaxla = (r: GranskningRad) => setBort((b) => new Set(b.has(nyckel(r)) ? [...b].filter((x) => x !== nyckel(r)) : [...b, nyckel(r)]));

  return (
    <div className="grid gap-[14px]">
      <div className="m-kort sticky top-2 z-20 flex flex-wrap items-center gap-2 px-5 py-3">
        <p className="m-dam mr-auto">
          {rader.length} av {kvar} som väntar
        </p>
        {far.godkanna ? (
          <>
            {forAlla ? (
              <button type="button" className="m-knapp-tyst m-liten" disabled={vantar} onClick={() => confirm(`Godkänn för alla ${forAlla} klubbar, också de som inte visas här?`) && skicka({ alla: visa })}>
                Godkänn alla {forAlla}
              </button>
            ) : null}
            <button type="button" className="m-knapp m-liten" disabled={vantar || !valda.length} onClick={() => skicka({ val: valda.map((r) => ({ id: r.id, format: r.ruta.format, sett: r.ruta.stampel })) })}>
              {vantar ? "Sparar…" : `Godkänn ${valda.length}`}
            </button>
          </>
        ) : (
          <p className="m-dam">En granskare eller administratör godkänner.</p>
        )}
      </div>
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      <ul className={rader[0]?.text ? "grid items-start gap-[14px] lg:grid-cols-2" : "grid grid-cols-2 items-start gap-[14px] sm:grid-cols-3 lg:grid-cols-4"}>
        {rader.map((r) => {
          const pa = !bort.has(nyckel(r));
          return (
            <li key={nyckel(r)} className={`m-kort grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2 p-3 transition-opacity ${pa ? "" : "opacity-45"}`}>
              {r.text ? (
                <div className="grid max-h-[420px] gap-4 overflow-y-auto p-2">
                  {r.text.map(([rubrik, text]) => (
                    <div key={rubrik}>
                      <p className="text-[13.5px] font-semibold">{rubrik}</p>
                      <p className="mt-1 whitespace-pre-wrap text-[14px] leading-relaxed [overflow-wrap:anywhere]">{text}</p>
                    </div>
                  ))}
                  {r.ruta.ai ? <AiMarke m={markning} plats="under" text={aiOrd(r.ruta) ?? undefined} alltid /> : null}
                </div>
              ) : (
                <MaterialBild r={r.ruta} klubb={r.klubb} markning={markning} />
              )}
              <label className="flex min-w-0 cursor-pointer items-center justify-between gap-2 px-1">
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-semibold">{r.klubb}</span>
                  {r.ruta.ai === "ai" ? <span className="m-dam block truncate text-[12px]">{r.ruta.matt}</span> : null}
                </span>
                {far.godkanna ? <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--m-ink)]" checked={pa} onChange={() => vaxla(r)} aria-label={`${r.klubb}, ${r.ruta.namn}`} /> : null}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
