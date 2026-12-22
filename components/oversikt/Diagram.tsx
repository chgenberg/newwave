"use client";

import { useState } from "react";
import type { Steg } from "@/lib/oversikt/dashboard";

export type Serie = { namn: string; varden: (number | null)[]; /** Datumen, när serien har egna (en annan period). */ dagar?: string[]; dampad?: boolean };

const dagNamn = (iso: string, steg: Steg) =>
  steg === "manad"
    ? new Date(iso).toLocaleDateString("sv-SE", { month: "short", year: "numeric", timeZone: "Europe/Stockholm" })
    : `${steg === "vecka" ? "V. från " : ""}${new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" })}`;

/** En jämn topp på axeln: 1, 2, 2,5 eller 5 gånger en tiopotens. */
function topp(max: number): number {
  if (max <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= max)!;
}

const farg = (i: number) => `var(--m-serie-${(i % 5) + 1})`;

/**
 * Utvecklingen för upp till fem serier i ett ljust kort: en linje på 2 px per serie i mallens seriefärger, alltid i
 * samma ordning, med namnen under rubriken. Pekaren (eller fingret) visar dagen och alla seriers värden, och Tabell
 * visar samma siffror som en tabell. `dampad` är jämförelsens linje (perioden innan): streckad i dämpad färg.
 */
export function Diagram({ rubrik, dagar, serier, steg, enhet, slut }: { rubrik: string; dagar: string[]; serier: Serie[]; steg: Steg; enhet: "kr" | "st" | "ordrar"; slut?: React.ReactNode }) {
  const [tabell, setTabell] = useState(false);
  const [vald, setVald] = useState<number | null>(null);
  const format = (n: number | null) => (n === null ? "–" : `${Math.round(n).toLocaleString("sv-SE")} ${enhet}`);
  const n = dagar.length;
  const max = topp(Math.max(0, ...serier.flatMap((s) => s.varden.map((v) => v ?? 0))));
  const [W, H] = [1000, 220];
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * W : W / 2);
  const y = (v: number) => H - (v / max) * H;
  const linje = (s: Serie) =>
    s.varden
      .slice(0, n)
      .map((v, i) => (v === null ? "" : `${i && s.varden[i - 1] !== null ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`))
      .join(" ");
  const peka = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setVald(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
  };
  const streck = (s: Serie, i: number) => (s.dampad ? "var(--m-muted)" : farg(i));
  // Datumen under axeln: först, sist och ett par emellan.
  const etiketter = [...new Set(n > 8 ? [0, Math.round((n - 1) / 3), Math.round(((n - 1) * 2) / 3), n - 1] : n > 2 ? [0, Math.round((n - 1) / 2), n - 1] : [0, n - 1])];
  return (
    <section className="m-kort m-upp grid min-w-0 gap-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-rubrik2">{rubrik}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {slut}
          <button type="button" className="m-knapp-tyst m-liten" aria-pressed={tabell} onClick={() => setTabell(!tabell)}>
            {tabell ? "Diagram" : "Tabell"}
          </button>
        </div>
      </div>
      {serier.length > 1 ? (
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[13.5px]">
          {serier.map((s, i) => (
            <li key={s.namn} className="flex min-w-0 items-center gap-2">
              <span className="h-0 w-4 shrink-0 border-t-2" style={{ borderColor: streck(s, i), borderStyle: s.dampad ? "dashed" : "solid" }} aria-hidden />
              <span className="truncate">{s.namn}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {tabell ? (
        <div className="-mx-6 max-h-[420px] overflow-auto">
          <table className="m-tabell">
            <thead>
              <tr>
                <th>{steg === "dag" ? "Dag" : steg === "vecka" ? "Vecka från" : "Månad"}</th>
                {serier.map((s) => (
                  <th key={s.namn} className="!text-right">
                    {s.namn}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dagar.map((d, i) => (
                <tr key={d} className="[&>td]:!h-11">
                  <td className="whitespace-nowrap">{dagNamn(d, steg)}</td>
                  {serier.map((s) => (
                    <td key={s.namn} className="whitespace-nowrap text-right tabular-nums">
                      {format(s.varden[i] ?? null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-[12px] text-[var(--m-muted)]">
          <div className="relative w-max min-w-[36px] text-right tabular-nums" style={{ height: H }} aria-hidden>
            {[1, 0.5, 0].map((d) => (
              <span key={d} className="absolute right-0 -translate-y-1/2" style={{ top: (1 - d) * H }}>
                {(max * d).toLocaleString("sv-SE")}
              </span>
            ))}
            {/* Bredden följer den längsta siffran. */}
            <span className="invisible">{max.toLocaleString("sv-SE")}</span>
          </div>
          <div className="relative touch-pan-y" style={{ height: H }} onPointerMove={peka} onPointerDown={peka} onPointerLeave={() => setVald(null)} role="img" aria-label={`${rubrik}. Knappen Tabell visar siffrorna.`}>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
              {[1, 0.5, 0].map((d) => (
                <line key={d} x1="0" x2={W} y1={y(max * d)} y2={y(max * d)} stroke="var(--m-line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              ))}
              {vald !== null ? <line x1={x(vald)} x2={x(vald)} y1="0" y2={H} stroke="var(--m-line-2)" strokeWidth="1" vectorEffect="non-scaling-stroke" /> : null}
              {[...serier.entries()].reverse().map(([i, s]) => (
                <path key={s.namn} d={linje(s)} fill="none" stroke={streck(s, i)} strokeWidth="2" strokeDasharray={s.dampad ? "5 4" : undefined} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
              ))}
            </svg>
            {(vald !== null || n === 1) &&
              serier.map((s, i) => {
                const v = s.varden[vald ?? 0];
                return v === null || v === undefined ? null : <span key={s.namn} className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[0_0_0_2px_var(--m-surface)]" style={{ left: `${(x(vald ?? 0) / W) * 100}%`, top: y(v), background: streck(s, i) }} />;
              })}
            {vald !== null ? (
              <div
                className="pointer-events-none absolute top-0 z-10 grid w-max max-w-[260px] gap-1.5 rounded-[var(--m-r-sm)] bg-[var(--m-stor-bg)] px-3.5 py-2.5 text-[12.5px] text-[var(--m-stor-ink)]"
                style={{ left: `${(x(vald) / W) * 100}%`, transform: `translateX(${vald > n / 2 ? "calc(-100% - 12px)" : "12px"})` }}
              >
                <span className="font-semibold">{dagNamn(dagar[vald], steg)}</span>
                {serier.map((s, i) => (
                  <span key={s.namn} className="flex items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.dampad ? "var(--m-stor-dam)" : farg(i) }} />
                    <span className="min-w-0 flex-1 truncate text-[var(--m-stor-dam)]">{s.dagar?.[vald] ? dagNamn(s.dagar[vald], steg) : s.namn}</span>
                    <span className="font-semibold tabular-nums">{format(s.varden[vald] ?? null)}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          <span />
          <div className="relative h-4" aria-hidden>
            {etiketter.map((i, k) => (
              <span key={i} className={`absolute whitespace-nowrap ${k && k < etiketter.length - 1 ? "hidden -translate-x-1/2 sm:block" : k ? "-translate-x-full" : ""}`} style={{ left: `${(x(i) / W) * 100}%` }}>
                {dagNamn(dagar[i], steg)}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
