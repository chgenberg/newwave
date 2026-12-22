"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { Mall } from "@/lib/bildmallar/mallar";

/** Samma gräns som servern har (lib/bildmallar/detalj.ts `MINST_DETALJ`). */
const MINST = 1000;
export type Utsnitt = { x: number; y: number; w: number; h: number };
/** Utsnittet att börja med: kring motivet, minst så stort som fotot måste räcka till. */
export function forstaUtsnitt(mitt: [number, number], bredd: number, hojd: number): Utsnitt {
  const sida = Math.min(bredd, hojd, Math.max(MINST, Math.min(bredd, hojd) * 0.5));
  const [w, h] = [sida / bredd, sida / hojd];
  const inne = (v: number, l: number) => Math.max(0, Math.min(1 - l, v - l / 2));
  return { x: inne(mitt[0], w), y: inne(mitt[1], h), w, h };
}

/** Närbildens utsnitt på fotot: dra i det för att flytta, i ett hörn för att ändra storleken. */
export function NarbildRam({ r, scen, onVal }: { r: Utsnitt; scen: React.RefObject<HTMLDivElement | null>; onVal: (r: Utsnitt) => void }) {
  const drag = useRef<{ horn: number | null; fran: [number, number]; start: Utsnitt } | null>(null);
  const punkt = (e: React.PointerEvent): [number, number] => {
    const b = scen.current!.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
  };
  const inne = (v: number, max = 1) => Math.max(0, Math.min(max, v));
  const ner = (e: React.PointerEvent, horn: number | null) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { horn, fran: punkt(e), start: r };
  };
  const flytta = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = punkt(e);
    const [dx, dy] = [x - d.fran[0], y - d.fran[1]];
    if (d.horn === null) return onVal({ ...d.start, x: inne(d.start.x + dx, 1 - d.start.w), y: inne(d.start.y + dy, 1 - d.start.h) });
    const [vanster, upp] = [d.horn === 0 || d.horn === 3, d.horn < 2];
    const [ax, ay] = [vanster ? d.start.x + d.start.w : d.start.x, upp ? d.start.y + d.start.h : d.start.y];
    const [bx, by] = [vanster ? Math.min(inne(x), ax - 0.05) : Math.max(inne(x), ax + 0.05), upp ? Math.min(inne(y), ay - 0.05) : Math.max(inne(y), ay + 0.05)];
    onVal({ x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) });
  };
  const lyssna = { onPointerMove: flytta, onPointerUp: () => (drag.current = null), onPointerCancel: () => (drag.current = null) };
  return (
    <>
      <div className="absolute cursor-move" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, boxShadow: "0 0 0 9999px var(--m-skugga), 0 0 0 2px var(--m-surface)", touchAction: "none" }} onPointerDown={(e) => ner(e, null)} {...lyssna} data-utsnitt />
      {[[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([x, y], i) => (
        <button key={i} type="button" aria-label={["Övre vänstra hörnet", "Övre högra hörnet", "Nedre högra hörnet", "Nedre vänstra hörnet"][i]} className="absolute h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--m-ink)] bg-[var(--m-surface)]" style={{ left: `${x * 100}%`, top: `${y * 100}%`, touchAction: "none", cursor: i % 2 ? "nesw-resize" : "nwse-resize" }} onPointerDown={(e) => ner(e, i)} {...lyssna} data-utsnittshorn={i} />
      ))}
    </>
  );
}

/** Raden under fotot: om fotot räcker till för utsnittet, och knappen som gör närbilden till en egen mall. */
export function NarbildRad({ mall, r, onAvbryt }: { mall: Mall; r: Utsnitt; onAvbryt: () => void }) {
  const router = useRouter();
  const [fel, setFel] = useState<string | null>(null);
  const [gor, setGor] = useState(false);
  const [b, h] = [Math.round(r.w * mall.bredd), Math.round(r.h * mall.hojd)];
  const racker = Math.min(b, h) >= MINST;
  async function skapa() {
    setGor(true);
    setFel(null);
    const svar = await fetch(`/api/v1/bildmallar/${mall.id}/detalj`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ruta: { x: Math.max(0, r.x), y: Math.max(0, r.y), w: Math.min(1, r.w), h: Math.min(1, r.h) } }) }).catch(() => null);
    const j = (await svar?.json().catch(() => null)) as { id?: string; fel?: string } | null;
    if (j?.id) return router.push(`/newwave/craft/bildmallar/${j.id}`);
    setGor(false);
    setFel(j?.fel ?? "Närbilden gick inte att göra.");
  }
  return (
    <div className="flex flex-wrap items-center gap-2 px-1 pb-1">
      <span className={`m-marke tabular-nums ${racker ? "m-gron" : "m-orange"}`} data-utsnittsmatt>
        {b.toLocaleString("sv-SE")} × {h.toLocaleString("sv-SE")} px{racker ? "" : " · för litet"}
      </span>
      <button type="button" className="m-knapp m-liten" disabled={!racker || gor} onClick={skapa} data-skapa-narbild>
        {gor ? "Skapar…" : "Skapa närbild"}
      </button>
      <button type="button" className="m-knapp-tyst m-liten" disabled={gor} onClick={onAvbryt}>
        Avbryt
      </button>
      {fel ? (
        <p role="alert" className="m-fel w-full">
          {fel}
        </p>
      ) : null}
    </div>
  );
}
