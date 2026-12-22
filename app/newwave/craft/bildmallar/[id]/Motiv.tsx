"use client";

/* eslint-disable @next/next/no-img-element -- motivet ritas av servern */
import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { Reglagen } from "@/components/poc/craft/TryckDelar";
import type { Pt } from "@/lib/bildmallar/motor";
import { type DelFarg, type DelSlag, FALT, inomYtan, MAX_DELAR, MINST, type MotivDel, nyDel, skalad, SLAG_NAMN, UPPSTALLNINGAR, type Uppstallning } from "@/lib/bildmallar/motivdel";
import { avbildning, motivkvot, paMotivet, type Redigerad } from "@/lib/bildmallar/redigera";
import type { Bildval } from "@/lib/bildmallar/val";
import { type Del as Tryckdel, klubbensRad, rensaDelar, type Uppsattning } from "@/lib/delar/regler";
import type { Dellage } from "@/lib/delar/tryck";
import type { Klubb } from "./KlubbSok";

export type Grafikval = { id: string; namn: string };
const FARGNAMN: Record<string, string> = { klubb1: "Klubbens färg 1", klubb2: "Klubbens färg 2", klubb3: "Klubbens färg 3", vit: "Vit", svart: "Svart" };
const PLUS = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/** Vad delen heter i listan: textens första rad, grafikens eller designens namn, annars slaget. */
function delnamn(d: MotivDel, val: Bildval[], grafik: Grafikval[]) {
  if (d.slag === "text") return d.text?.split("\n")[0].trim() || "Text";
  if (d.slag === "grafik") return grafik.find((g) => g.id === d.grafik)?.namn ?? "Grafik";
  if (d.slag === "design") return val.find((v) => v.id === d.design)?.namn ?? "Design";
  return SLAG_NAMN[d.slag];
}

// ── På fotot ────────────────────────────────────────────────────────────────

/**
 * Delarna på fotot, var de ligger i bilden: dra i en del för att flytta den, i ett hörn för att göra den större. En
 * text får rutan man drar upp; ett märke eller en design behåller sin form. Mitten håller fast.
 */
export function MotivRamar({ yta, W, H, scen, vald, onVal, onDelar }: { yta: Redigerad; W: number; H: number; scen: React.RefObject<HTMLDivElement | null>; vald: string | null; onVal: (id: string) => void; onDelar: (d: MotivDel[]) => void }) {
  const f = useMemo(() => avbildning(yta, W, H), [yta, W, H]);
  const kvot = useMemo(() => motivkvot(yta, W, H), [yta, W, H]);
  const drag = useRef<{ id: string; horn: number | null; fran: Pt; start: MotivDel } | null>(null);
  const [fast, setFast] = useState(false);
  const delar = yta.delar ?? [];

  const under = (e: { clientX: number; clientY: number }, fran: Pt): Pt => {
    const r = scen.current!.getBoundingClientRect();
    return paMotivet(f, [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height], fran);
  };
  const byt = (id: string, ny: MotivDel) => onDelar(delar.map((d) => (d.id === id ? inomYtan(ny) : d)));

  function ner(e: React.PointerEvent, d: MotivDel, horn: number | null) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    onVal(d.id);
    drag.current = { id: d.id, horn, fran: under(e, [d.x + d.w / 2, d.y + d.h / 2]), start: d };
  }
  function flytta(e: React.PointerEvent) {
    const g = drag.current;
    if (!g) return;
    const p = under(e, g.fran);
    const s = g.start;
    if (g.horn === null) {
      let x = s.x + p[0] - g.fran[0];
      const mitten = Math.abs(x + s.w / 2 - 0.5) < 0.015;
      if (mitten) x = 0.5 - s.w / 2;
      setFast(mitten);
      return byt(g.id, { ...s, x, y: s.y + p[1] - g.fran[1] });
    }
    const [vanster, upp] = [g.horn === 0 || g.horn === 3, g.horn < 2];
    // Hörnet mitt emot står still.
    const [ax, ay] = [vanster ? s.x + s.w : s.x, upp ? s.y + s.h : s.y];
    let [w, h] = [Math.max(MINST, vanster ? ax - p[0] : p[0] - ax), Math.max(MINST, upp ? ay - p[1] : p[1] - ay)];
    const [maxW, maxH] = [vanster ? ax : 1 - ax, upp ? ay : 1 - ay];
    if (s.slag === "text") [w, h] = [Math.min(w, maxW), Math.min(h, maxH)];
    else {
      const k = Math.max(MINST / Math.min(s.w, s.h), Math.min(Math.max(w / s.w, h / s.h), maxW / s.w, maxH / s.h));
      [w, h] = [s.w * k, s.h * k];
    }
    byt(g.id, { ...s, w, h, x: vanster ? ax - w : ax, y: upp ? ay - h : ay });
  }
  const upp = () => {
    drag.current = null;
    setFast(false);
  };

  /** Hörnen och kanterna på en ruta som den ligger på fotot; en böjd yta ger böjda kanter. */
  const ram = (d: Pick<MotivDel, "x" | "y" | "w" | "h" | "rot">, n = 10) => {
    const a = ((d.rot ?? 0) * Math.PI) / 180;
    const [cx, cy] = [d.x + d.w / 2, d.y + d.h / 2];
    const punkt = (sx: number, sy: number): Pt => {
      const [dx, dy] = [(sx * d.w * kvot) / 2, (sy * d.h) / 2];
      return f(cx + (dx * Math.cos(a) - dy * Math.sin(a)) / kvot, cy + dx * Math.sin(a) + dy * Math.cos(a));
    };
    const horn: Pt[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const kant = horn.flatMap(([x, y], i) => {
      const [x2, y2] = horn[(i + 1) % 4];
      return Array.from({ length: n }, (_, k) => punkt(x + ((x2 - x) * k) / n, y + ((y2 - y) * k) / n));
    });
    return { horn: horn.map(([x, y]) => punkt(x, y)), kant };
  };
  const poly = (p: Pt[]) => p.map((q) => `${q[0]},${q[1]}`).join(" ");
  const nu = delar.find((d) => d.id === vald);

  return (
    <>
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" onPointerMove={flytta} onPointerUp={upp} onPointerCancel={upp}>
        <polygon points={poly(ram({ x: 0, y: 0, w: 1, h: 1 }).kant)} fill="none" stroke="var(--m-muted)" strokeWidth="1" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" pointerEvents="none" />
        {fast ? <polyline points={poly([f(0.5, 0), f(0.5, 0.5), f(0.5, 1)])} fill="none" stroke="var(--m-rosa)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" pointerEvents="none" /> : null}
        {[...delar]
          // De små överst, och den valda allra överst, så att de går att träffa.
          .sort((a, b) => Number(a.id === vald) - Number(b.id === vald) || b.w * b.h - a.w * a.h)
          .map((d) => (
            <Fragment key={d.id}>
            {d.id === vald ? <polygon points={poly(ram(d).kant)} fill="none" stroke="var(--m-surface)" strokeWidth="5" vectorEffect="non-scaling-stroke" pointerEvents="none" opacity="0.85" /> : null}
            <polygon
              points={poly(ram(d).kant)}
              fill="transparent"
              stroke={d.id === vald ? "var(--m-bla)" : "transparent"}
              strokeWidth={d.id === vald ? 2 : 1}
              vectorEffect="non-scaling-stroke"
              className={d.id === vald ? "" : "hover:stroke-[var(--m-bla)]"}
              style={{ cursor: "move", pointerEvents: "all", touchAction: "none" }}
              onPointerDown={(e) => ner(e, d, null)}
              data-del={d.id}
            />
            </Fragment>
          ))}
      </svg>
      {nu
        ? ram(nu).horn.map((h, i) => (
            <button
              key={i}
              type="button"
              aria-label={["Övre vänstra hörnet", "Övre högra hörnet", "Nedre högra hörnet", "Nedre vänstra hörnet"][i]}
              className="absolute h-[20px] w-[20px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--m-bla)] bg-[var(--m-surface)] shadow-[0_2px_8px_var(--m-djup)] after:absolute after:-inset-2.5 after:content-['']"
              style={{ left: `${h[0] * 100}%`, top: `${h[1] * 100}%`, touchAction: "none", cursor: i % 2 ? "nesw-resize" : "nwse-resize" }}
              onPointerDown={(e) => ner(e, nu, i)}
              onPointerMove={flytta}
              onPointerUp={upp}
              onPointerCancel={upp}
              onKeyDown={(e) => {
                const steg = e.shiftKey ? 0.05 : 0.01;
                const d = { ArrowLeft: [-steg, 0], ArrowRight: [steg, 0], ArrowUp: [0, -steg], ArrowDown: [0, steg] }[e.key];
                if (!d) return;
                e.preventDefault();
                byt(nu.id, { ...nu, x: nu.x + d[0], y: nu.y + d[1] });
              }}
              data-delhorn={i}
            />
          ))
        : null}
    </>
  );
}

// ── Reglagen ────────────────────────────────────────────────────────────────

export function Reglage({ etikett, min, max, steg, varde, visa, disabled, onVal }: { etikett: string; min: number; max: number; steg: number; varde: number; visa: string; disabled?: boolean; onVal: (v: number) => void }) {
  const id = useId();
  return (
    <div className="m-falt">
      <label htmlFor={id} className="flex items-center justify-between">
        {etikett} <span className="tabular-nums">{visa}</span>
      </label>
      <input id={id} type="range" min={min} max={max} step={steg} value={varde} disabled={disabled} onChange={(e) => onVal(Number(e.target.value))} className="w-full accent-[var(--m-ink)] disabled:opacity-40" />
    </div>
  );
}

export function Brytare({ etikett, pa, disabled, onVal }: { etikett: string; pa: boolean; disabled?: boolean; onVal: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[14px]">{etikett}</span>
      <button type="button" role="switch" aria-checked={pa} aria-label={etikett} className="m-brytare" disabled={disabled} onClick={() => onVal(!pa)} />
    </div>
  );
}

export function Lista({ id, etikett, varde, forst, val, onVal }: { id: string; etikett: string; varde: string; forst?: { id: string; namn: string }[]; val: Bildval[]; onVal: (v: string) => void }) {
  const stilar = [...new Set(val.map((v) => v.stil))];
  return (
    <div className="m-falt">
      <label htmlFor={id}>{etikett}</label>
      <select id={id} value={varde} onChange={(e) => onVal(e.target.value)}>
        {forst?.map((f) => (
          <option key={f.id} value={f.id}>
            {f.namn}
          </option>
        ))}
        {stilar.map((s) => (
          <optgroup key={s} label={s}>
            {val
              .filter((v) => v.stil === s)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.namn}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

/** Delarna i ytans egna motiv: en uppställning att börja med, delarna, och den valda delens reglage. */
export function MotivPanel({ yta, onDelar, vald, onVal, val, typsnitt, grafik, onGrafik, klubb, wordmark }: { yta: Redigerad; onDelar: (d: MotivDel[]) => void; vald: string | null; onVal: (id: string | null) => void; val: Bildval[]; typsnitt: Bildval[]; grafik: Grafikval[]; onGrafik: (g: Grafikval) => void; klubb: Klubb | null; wordmark: string }) {
  const delar = yta.delar ?? [];
  const [lagger, setLagger] = useState(false);
  const [laddarUpp, setLaddarUpp] = useState(false);
  const d = delar.find((x) => x.id === vald);
  const andra = (a: Partial<MotivDel>) => d && onDelar(delar.map((x) => (x.id === d.id ? { ...x, ...a } : x)));
  const designer = val.filter((v) => v.id.startsWith("ds-"));
  const uppstallning = (Object.keys(UPPSTALLNINGAR) as Uppstallning[]).find((u) => JSON.stringify(UPPSTALLNINGAR[u].delar) === JSON.stringify(delar));

  function lagg(slag: DelSlag, mer: Partial<MotivDel> = {}) {
    if (slag === "grafik" && !mer.grafik && !grafik.length) return setLaddarUpp(true);
    const ny = nyDel(slag, delar, { ...(slag === "design" ? { design: designer[0]?.id } : slag === "grafik" ? { grafik: grafik[0]?.id } : {}), ...mer });
    onDelar([...delar, ny]);
    onVal(ny.id);
    setLagger(false);
  }

  return (
    <div className="grid gap-4" data-motivpanel>
      {uppstallning ? (
        <div className="m-val" role="group" aria-label="Uppställning">
          {(Object.keys(UPPSTALLNINGAR) as Uppstallning[]).map((u) => (
            <button
              key={u}
              type="button"
              aria-pressed={u === uppstallning}
              onClick={() => {
                onDelar(UPPSTALLNINGAR[u].delar.map((x) => ({ ...x })));
                onVal(null);
              }}
              data-uppstallning={u}
            >
              {UPPSTALLNINGAR[u].namn}
            </button>
          ))}
        </div>
      ) : null}

      <ul className="grid gap-0.5 rounded-[var(--m-r-sm)] p-1 shadow-[inset_0_0_0_1px_var(--m-line)]" aria-label="Delar">
        {delar.map((x) => (
          <li key={x.id} className={`flex min-h-[42px] items-center gap-2 rounded-[10px] pl-3 pr-1 ${x.id === vald ? "bg-[var(--m-hov)]" : ""}`}>
            <button type="button" className="min-w-0 flex-1 truncate border-0 bg-transparent py-2 text-left text-[14px] font-semibold text-[var(--m-ink)]" aria-pressed={x.id === vald} onClick={() => onVal(x.id === vald ? null : x.id)} data-valj-del={x.id}>
              {delnamn(x, val, grafik)}
            </button>
            {delar.length > 1 ? (
              <button
                type="button"
                className="grid h-8 w-8 place-items-center rounded-full border-0 bg-transparent text-[18px] leading-none text-[var(--m-muted)] hover:bg-[var(--m-line)] hover:text-[var(--m-ink)]"
                aria-label={`Ta bort ${delnamn(x, val, grafik)}`}
                onClick={() => {
                  onDelar(delar.filter((y) => y.id !== x.id));
                  if (x.id === vald) onVal(null);
                }}
              >
                ×
              </button>
            ) : null}
          </li>
        ))}
        <li>
          {lagger ? (
            <div className="m-val p-2" role="group" aria-label="Lägg till">
              {(["wordmark", "marke", "text", "design", "grafik"] as const)
                .filter((s) => s !== "design" || designer.length)
                .map((s) => (
                  <button key={s} type="button" onClick={() => lagg(s)} data-lagg={s}>
                    {SLAG_NAMN[s]}
                  </button>
                ))}
            </div>
          ) : (
            <button type="button" className="flex min-h-[42px] w-full items-center gap-2 rounded-[10px] border-0 bg-transparent px-3 text-[14px] font-semibold text-[var(--m-muted)] hover:text-[var(--m-ink)] disabled:opacity-45 [&_svg]:h-4 [&_svg]:w-4" disabled={delar.length >= MAX_DELAR} onClick={() => setLagger(true)} data-lagg-till>
              {PLUS} Lägg till
            </button>
          )}
        </li>
      </ul>

      {d ? <Delen key={d.id} d={d} andra={andra} val={val} designer={designer} typsnitt={typsnitt} grafik={grafik} klubb={klubb} yta={yta} wordmark={wordmark} onLaddaUpp={() => setLaddarUpp(true)} onOverst={delar.length > 1 && delar.at(-1)!.id !== d.id ? () => onDelar([...delar.filter((x) => x.id !== d.id), d]) : undefined} /> : null}

      <GrafikUpp
        oppen={laddarUpp}
        onStang={() => setLaddarUpp(false)}
        onKlar={(g) => {
          onGrafik(g);
          setLaddarUpp(false);
          if (d?.slag === "grafik") andra({ grafik: g.id });
          else lagg("grafik", { grafik: g.id });
        }}
      />
    </div>
  );
}

function Delen({ d, andra, val, designer, typsnitt, grafik, klubb, yta, wordmark, onLaddaUpp, onOverst }: { d: MotivDel; andra: (a: Partial<MotivDel>) => void; val: Bildval[]; designer: Bildval[]; typsnitt: Bildval[]; grafik: Grafikval[]; klubb: Klubb | null; yta: Redigerad; wordmark: string; onLaddaUpp: () => void; onOverst?: () => void }) {
  const id = useId();
  const [mer, setMer] = useState(false);
  const falt = useRef<HTMLTextAreaElement>(null);
  const [cx, cy] = [d.x + d.w / 2, d.y + d.h / 2];
  const lage = (mitt: number, storlek: number) => (storlek >= 0.999 ? 0 : Math.round(((mitt - 0.5) / ((1 - storlek) / 2)) * 100));
  const plats = (v: number, storlek: number) => 0.5 + (v / 100) * ((1 - storlek) / 2) - storlek / 2;
  const [sid, hojd] = [lage(cx, d.w), lage(cy, d.h)];

  function infoga(f: string) {
    const el = falt.current;
    const text = d.text ?? "";
    const [a, b] = el ? [el.selectionStart, el.selectionEnd] : [text.length, text.length];
    const luft = /[^\s–-]$/.test(text.slice(0, a)) ? " " : "";
    andra({ text: `${text.slice(0, a)}${luft}{${f}}${text.slice(b)}` });
    const till = a + luft.length + f.length + 2;
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(till, till);
    });
  }

  return (
    <div className="grid gap-4 border-t border-[var(--m-line)] pt-4">
      {d.slag === "text" ? (
        <>
          <div className="grid gap-2">
            <textarea ref={falt} value={d.text ?? ""} rows={2} maxLength={300} aria-label="Text" className="m-in" onChange={(e) => andra({ text: e.target.value })} data-deltext />
            <div className="flex flex-wrap gap-1" role="group" aria-label="Byts per klubb">
              {(Object.keys(FALT) as (keyof typeof FALT)[]).map((f) => (
                <button key={f} type="button" className="m-marke cursor-pointer border-0 hover:text-[var(--m-ink)]" onClick={() => infoga(f)} data-falt={f}>
                  {FALT[f]}
                </button>
              ))}
            </div>
          </div>
          <Lista id={`${id}-font`} etikett="Typsnitt" varde={d.typsnitt ?? "anton"} forst={[{ id: "klubb", namn: "Klubbens eget" }]} val={typsnitt} onVal={(v) => andra({ typsnitt: v })} />
          <Brytare etikett="Versaler" pa={Boolean(d.versal)} onVal={(v) => andra({ versal: v || undefined })} />
        </>
      ) : null}

      {d.slag === "wordmark" ? (
        <>
          <Lista id={`${id}-wm`} etikett="Wordmark" varde={d.mall ?? ""} forst={[{ id: "", namn: "Det som väljs i körningen" }]} val={val.filter((v) => !v.id.startsWith("ds-"))} onVal={(v) => andra({ mall: v || undefined, andring: undefined })} />
          {klubb && (d.mall || (wordmark && !wordmark.startsWith("ds-"))) ? <Wordmarkdelar mall={d.mall ?? wordmark} stor={d.andring?.stor} klubb={klubb} plagg={yta.plagg ?? yta.egen?.farg ?? (yta.mork ? "#1A1A1C" : "#F4F4F2")} onVal={(stor) => andra({ mall: d.mall ?? wordmark, andring: stor ? { stor } : undefined })} /> : null}
        </>
      ) : null}

      {d.slag === "design" ? (
        <>
          <Lista id={`${id}-ds`} etikett="Design" varde={d.design ?? ""} val={designer} onVal={(v) => andra({ design: v })} />
          <Brytare etikett="Med klubbens märke" pa={!d.utanMarke} onVal={(v) => andra({ utanMarke: v ? undefined : true })} />
        </>
      ) : null}

      {d.slag === "grafik" ? (
        <div className="grid gap-2">
          <Lista id={`${id}-gr`} etikett="Grafik" varde={d.grafik ?? ""} val={grafik.map((g) => ({ ...g, stil: "Uppladdad" }))} onVal={(v) => andra({ grafik: v })} />
          <button type="button" className="m-lank justify-self-start text-[13.5px]" onClick={onLaddaUpp}>
            Ladda upp
          </button>
        </div>
      ) : null}

      {d.slag !== "marke" ? <Farger d={d} klubb={klubb} onVal={(farg) => andra({ farg })} /> : null}

      <Reglage etikett="Storlek" min={5} max={100} steg={1} varde={Math.round(Math.max(d.w, d.h) * 100)} visa={`${Math.round(Math.max(d.w, d.h) * 100)} %`} onVal={(v) => andra(skalad(d, v / 100 / Math.max(d.w, d.h)))} />
      <Reglage etikett="Sidled" min={-100} max={100} steg={1} varde={sid} disabled={d.w >= 0.999} visa={!sid ? "Mitten" : sid < 0 ? "Vänster" : "Höger"} onVal={(v) => andra({ x: plats(Math.abs(v) < 4 ? 0 : v, d.w) })} />
      <Reglage etikett="Höjdled" min={-100} max={100} steg={1} varde={hojd} disabled={d.h >= 0.999} visa={!hojd ? "Mitten" : hojd < 0 ? "Högre" : "Lägre"} onVal={(v) => andra({ y: plats(Math.abs(v) < 4 ? 0 : v, d.h) })} />

      {mer ? (
        <>
          {d.slag === "text" ? (
            <>
              <div className="m-falt">
                <span className="m-falt-namn">Justering</span>
                <div className="m-filter justify-self-start" role="group" aria-label="Justering">
                  {(["vanster", "mitt", "hoger"] as const).map((j) => (
                    <button key={j} type="button" aria-pressed={(d.just ?? "mitt") === j} onClick={() => andra({ just: j === "mitt" ? undefined : j })}>
                      {{ vanster: "Vänster", mitt: "Mitten", hoger: "Höger" }[j]}
                    </button>
                  ))}
                </div>
              </div>
              <Brytare etikett="Bryt långa rader" pa={Boolean(d.bryt)} onVal={(v) => andra({ bryt: v || undefined })} />
              <Reglage etikett="Spärr" min={-5} max={60} steg={1} varde={Math.round((d.sparr ?? 0) * 100)} visa={`${Math.round((d.sparr ?? 0) * 100)} %`} onVal={(v) => andra({ sparr: v ? v / 100 : undefined })} />
              <Reglage etikett="Radavstånd" min={70} max={200} steg={5} varde={Math.round((d.rad ?? 1.05) * 100)} visa={`${Math.round((d.rad ?? 1.05) * 100)} %`} onVal={(v) => andra({ rad: v / 100 })} />
              <Reglage etikett="Båge" min={-120} max={120} steg={5} varde={d.bage ?? 0} visa={`${d.bage ?? 0}°`} onVal={(v) => andra({ bage: v || undefined })} />
              <Reglage etikett="Högsta bokstavshöjd" min={5} max={100} steg={1} varde={Math.round((d.storlek ?? 1) * 100)} visa={d.storlek ? `${Math.round(d.storlek * 100)} %` : "Fyller rutan"} onVal={(v) => andra({ storlek: v >= 100 ? undefined : v / 100 })} />
            </>
          ) : null}
          <Reglage etikett="Vridning" min={-180} max={180} steg={1} varde={d.rot ?? 0} visa={`${d.rot ?? 0}°`} onVal={(v) => andra({ rot: Math.abs(v) < 2 ? undefined : v })} />
          {onOverst ? (
            <button type="button" className="m-knapp-tyst m-liten justify-self-start" onClick={onOverst}>
              Lägg överst
            </button>
          ) : null}
        </>
      ) : (
        <button type="button" className="m-lank justify-self-start text-[13.5px]" onClick={() => setMer(true)} data-fler-val>
          Fler val
        </button>
      )}
    </div>
  );
}

/** Delens färg: som den är gjord, klubbens färger, vit, svart eller en egen. */
function Farger({ d, klubb, onVal }: { d: MotivDel; klubb: Klubb | null; onVal: (f: DelFarg | undefined) => void }) {
  const id = useId();
  const nu = d.farg ?? (d.slag === "text" ? "klubb1" : undefined);
  const egen = nu?.startsWith("#") ? nu : null;
  const klubbens = (klubb?.farger?.length ? klubb.farger : ["", ""]).slice(0, 3);
  const prick = (pa: boolean) => `grid h-8 w-8 cursor-pointer place-items-center rounded-full border-0 text-[11px] font-bold ${pa ? "ring-2 ring-[var(--m-ink)] ring-offset-2" : "hover:ring-1 hover:ring-[var(--m-line-2)] hover:ring-offset-1"}`;
  const ljus = (hex: string) => parseInt(hex.slice(1, 3) || "99", 16) * 0.3 + parseInt(hex.slice(3, 5) || "99", 16) * 0.59 + parseInt(hex.slice(5, 7) || "99", 16) * 0.11 > 150;
  return (
    <div className="m-falt">
      <span className="m-falt-namn">Färg</span>
      <div className="flex flex-wrap items-center gap-2.5" role="group" aria-label="Färg">
        {d.slag !== "text" ? (
          <button type="button" aria-pressed={!nu} className={`h-8 cursor-pointer rounded-full border-0 px-3 text-[12.5px] font-semibold ${!nu ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "bg-[var(--m-hov)] text-[var(--m-ink)]"}`} onClick={() => onVal(undefined)}>
            Som den är
          </button>
        ) : null}
        {klubbens.map((hex, i) => {
          const f = `klubb${i + 1}` as DelFarg;
          return (
            <button key={f} type="button" aria-pressed={nu === f} aria-label={FARGNAMN[f]} title={FARGNAMN[f]} className={prick(nu === f)} style={{ background: hex || "var(--m-tint)", color: hex && !ljus(hex) ? "#FFFFFF" : "#111111", boxShadow: nu === f ? undefined : "inset 0 0 0 1px rgba(0,0,0,0.18)" }} onClick={() => onVal(f)} data-delfarg={f}>
              {i + 1}
            </button>
          );
        })}
        {(["vit", "svart"] as const).map((f) => (
          <button key={f} type="button" aria-pressed={nu === f} aria-label={FARGNAMN[f]} title={FARGNAMN[f]} className={prick(nu === f)} style={{ background: f === "vit" ? "#FFFFFF" : "#111111", boxShadow: nu === f ? undefined : "inset 0 0 0 1px rgba(0,0,0,0.18)" }} onClick={() => onVal(f)} data-delfarg={f} />
        ))}
        <label htmlFor={id} title="Egen färg" className={`relative ${prick(Boolean(egen))}`} style={{ background: egen ?? "conic-gradient(from 90deg, #E5484D, #F5D90A, #46A758, #0091FF, #8E4EC6, #E5484D)" }}>
          <span className="sr-only">Egen färg</span>
          <input id={id} type="color" value={egen ?? "#808080"} onChange={(e) => onVal(e.target.value.toUpperCase() as DelFarg)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </label>
      </div>
    </div>
  );
}

/** En egen grafik, med bekräftelsen av rätten att använda den. */
function GrafikUpp({ oppen, onStang, onKlar }: { oppen: boolean; onStang: () => void; onKlar: (g: Grafikval) => void }) {
  const [fel, setFel] = useState<string | null>(null);
  const [laddar, setLaddar] = useState(false);
  async function skicka(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    const form = new FormData(e.currentTarget);
    form.set("ratt", new Date().toISOString());
    setLaddar(true);
    setFel(null);
    const r = await fetch("/api/v1/bildmallar/grafik", { method: "POST", body: form }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { grafik?: Grafikval; fel?: string } | null;
    setLaddar(false);
    if (j?.grafik) onKlar(j.grafik);
    else setFel(j?.fel ?? "Filen gick inte att ladda upp.");
  }
  return (
    <Ruta titel="Ladda upp grafik" oppen={oppen} onStang={onStang} last={laddar}>
      <form onSubmit={skicka} className="grid gap-4">
        <div className="m-falt">
          <label htmlFor="gr-fil">Fil</label>
          <input id="gr-fil" name="file" type="file" accept="image/svg+xml,image/png,image/jpeg,image/webp" required className="text-[13.5px]" />
        </div>
        <label className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-snug">
          <input type="checkbox" required className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--m-ink)]" />
          <span>Vi har rätt att använda grafiken.</span>
        </label>
        <button type="submit" className="m-knapp m-bred" disabled={laddar}>
          {laddar ? "Laddar upp…" : "Ladda upp"}
        </button>
        {fel ? (
          <p role="alert" className="m-fel">
            {fel}
          </p>
        ) : null}
      </form>
    </Ruta>
  );
}

/** Wordmarkets egna delar: varje rad och märke större, flyttad, i en annan av klubbens färger eller dold, som i klubbflödet. */
function Wordmarkdelar({ mall, stor, klubb, plagg, onVal }: { mall: string; stor?: Uppsattning; klubb: Klubb; plagg: string; onVal: (stor: Uppsattning | undefined) => void }) {
  const [oppen, setOppen] = useState(false);
  const [lage, setLage] = useState<Dellage | null>(null);
  const [fel, setFel] = useState<string | null>(null);
  const [vald, setVald] = useState<string | null>(null);
  const u = stor ?? {};
  const nyckel = oppen ? JSON.stringify({ mall, klubb: klubb.id, plagg, stor }) : null;
  useEffect(() => {
    if (!nyckel) return;
    const stopp = new AbortController();
    const t = setTimeout(async () => {
      const r = await fetch("/api/v1/bildmallar/wordmark", { method: "POST", headers: { "Content-Type": "application/json" }, body: nyckel, signal: stopp.signal }).catch(() => null);
      const j = (await r?.json().catch(() => null)) as (Dellage & { fel?: string }) | null;
      if (stopp.signal.aborted) return;
      if (j?.delar) setLage(j);
      setFel(j?.delar ? null : (j?.fel ?? "Wordmarket gick inte att rita."));
    }, 140);
    return () => {
      clearTimeout(t);
      stopp.abort();
    };
  }, [nyckel]);
  const satt = (k: string, d: Partial<Tryckdel>) => onVal(rensaDelar({ stor: { ...u, [k]: { ...u[k], ...d } } })?.stor);
  const felFor = (k: string) => lage?.problem.find((p) => p.nyckel === k)?.fel;
  return (
    <>
      <button type="button" className="m-knapp-tyst m-liten justify-self-start" onClick={() => setOppen(true)} data-andra-wordmark>
        Ändra delarna {stor ? <small>{Object.keys(stor).length}</small> : null}
      </button>
      <Ruta titel="Ändra wordmarket" bred oppen={oppen} onStang={() => setOppen(false)}>
        {lage ? (
          <div className="grid gap-5">
            <div className="grid aspect-[4/3] place-items-center overflow-hidden rounded-[var(--m-r-sm)] shadow-[inset_0_0_0_1px_var(--m-line)]" style={{ background: lage.bakgrund }}>
              <div className="relative" style={lage.kvot > 4 / 3 ? { width: "82%", aspectRatio: lage.kvot } : { height: "82%", aspectRatio: lage.kvot }}>
                <img src={lage.bild} alt="Wordmarket" className="absolute inset-0 h-full w-full" />
                {[...lage.delar]
                  .filter((d) => d.ruta)
                  .sort((a, b) => b.ruta!.w * b.ruta!.h - a.ruta!.w * a.ruta!.h)
                  .map((d) => (
                    <button key={d.nyckel} type="button" aria-label={d.namn} aria-pressed={vald === d.nyckel} onClick={() => setVald(d.nyckel)} className={`absolute rounded-[4px] border-0 bg-transparent ${vald === d.nyckel ? "outline outline-2 outline-offset-2 outline-[var(--m-bla)]" : ""}`} style={{ left: `${d.ruta!.x * 100}%`, top: `${d.ruta!.y * 100}%`, width: `${d.ruta!.w * 100}%`, height: `${d.ruta!.h * 100}%` }} />
                  ))}
              </div>
            </div>
            <ul className="m-kort m-lista shadow-[inset_0_0_0_1px_var(--m-line)]">
              {lage.delar.map((d) => (
                <li key={d.nyckel} className="border-t border-[var(--m-line)] first:border-t-0">
                  <div className="flex min-h-[52px] items-center gap-3 px-4">
                    <button type="button" className="min-w-0 flex-1 border-0 bg-transparent py-3 text-left text-[var(--m-ink)]" aria-expanded={vald === d.nyckel} onClick={() => setVald((v) => (v === d.nyckel ? null : d.nyckel))} data-wmdel={d.nyckel}>
                      <span className={`block truncate text-[14.5px] font-semibold ${d.ruta ? "" : "text-[var(--m-muted)]"}`}>{d.namn}</span>
                      {felFor(d.nyckel) ? <span className="m-fel block text-[12.5px]">{felFor(d.nyckel)}</span> : null}
                    </button>
                    <button type="button" role="switch" aria-checked={Boolean(d.ruta)} aria-label={`Visa ${d.namn}`} className="m-brytare" onClick={() => satt(d.nyckel, { dold: d.ruta ? true : undefined })} />
                  </div>
                  {/* Raderna med klubbens namn skrivs inte om: mallen ritas för många klubbar. Måttet i cm gäller tryck, inte bilden. */}
                  {vald === d.nyckel && d.ruta ? <Reglagen d={{ ...d, hojdCm: undefined }} v={u[d.nyckel] ?? {}} skriv={!klubbensRad(d.nyckel)} onVal={(x) => satt(d.nyckel, x)} /> : null}
                </li>
              ))}
            </ul>
            {stor ? (
              <button type="button" className="m-knapp-tyst justify-self-start" onClick={() => onVal(undefined)}>
                Som i designen
              </button>
            ) : null}
          </div>
        ) : (
          <div className="m-vanta relative h-[60px]" aria-hidden />
        )}
        {fel ? (
          <p role="alert" className="m-fel mt-4">
            {fel}
          </p>
        ) : null}
      </Ruta>
    </>
  );
}
