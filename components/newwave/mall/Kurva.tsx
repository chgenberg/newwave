"use client";

import { useId, useState } from "react";

type Punkt = { fran: string; varde: number };

type Steg = "dag" | "vecka" | "manad";

const dagNamn = (iso: string, steg: Steg) =>
  steg === "manad"
    ? new Date(iso).toLocaleDateString("sv-SE", { month: "short", year: "numeric", timeZone: "Europe/Stockholm" })
    : `${steg === "vecka" ? "Veckan från " : ""}${new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" })}`;

/**
 * Kurvan i det mörka kortet (mallen): en serie över perioden, en linje på 2 px med en svag yta under. Pekaren visar
 * dagen och värdet; en dold tabell bär samma siffror för skärmläsare. Ritas i textens färg (vit på det mörka kortet).
 * `enhet` är hur värdet skrivs: kronor eller antal. `innan` är värdena i perioden före, dag för dag: en streckad linje,
 * när något hände då. En dag med fler returer än köp ligger under noll.
 */
export function Kurva({ serie, innan = [], enhet, steg = "dag", hojd = 128 }: { serie: Punkt[]; innan?: number[]; enhet: "kr" | "st"; steg?: Steg; hojd?: number }) {
  const format = (n: number) => `${Math.round(n).toLocaleString("sv-SE")} ${enhet}`;
  const id = useId();
  const [vald, setVald] = useState<number | null>(null);
  if (serie.length < 2) return null;
  const W = 1000;
  const H = hojd;
  const fore = innan.slice(0, serie.length);
  const visaFore = fore.length > 1 && fore.some(Boolean);
  const alla = [...serie.map((p) => p.varde), ...fore];
  const max = Math.max(...alla, 1);
  const min = Math.min(...alla, 0);
  const x = (i: number) => (i / (serie.length - 1)) * W;
  const y = (v: number) => H - 6 - ((v - min) / (max - min)) * (H - 26);
  const linje = serie.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.varde).toFixed(1)}`).join(" ");
  const yta = `${linje} L${W} ${H} L0 ${H} Z`;
  const peka = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setVald(Math.round(((e.clientX - r.left) / r.width) * (serie.length - 1)));
  };
  const p = vald !== null ? serie[Math.max(0, Math.min(serie.length - 1, vald))] : null;
  const pi = vald !== null ? Math.max(0, Math.min(serie.length - 1, vald)) : 0;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[128px] w-full touch-pan-y" style={{ height: H }} onPointerMove={peka} onPointerLeave={() => setVald(null)} aria-hidden>
        <defs>
          <linearGradient id={`${id}-yta`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.22" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {visaFore ? <path d={fore.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ")} fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" /> : null}
        <path d={yta} fill={`url(#${id}-yta)`} />
        <path d={linje} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        {p ? <line x1={x(pi)} x2={x(pi)} y1="0" y2={H} stroke="currentColor" strokeOpacity="0.35" strokeWidth="1" vectorEffect="non-scaling-stroke" /> : null}
      </svg>
      {p ? (
        <>
          <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current shadow-[0_0_0_2px_var(--m-stor-bg)]" style={{ left: `${(pi / (serie.length - 1)) * 100}%`, top: y(p.varde) }} />
          <span
            className="pointer-events-none absolute top-0 whitespace-nowrap rounded-full bg-[var(--m-stor-ink)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--m-stor-bg)]"
            style={{ left: `${(pi / (serie.length - 1)) * 100}%`, transform: `translateX(${pi > serie.length / 2 ? "-100%" : "0"})` }}
          >
            {dagNamn(p.fran, steg)} · {format(p.varde)}
            {visaFore && fore[pi] !== undefined ? ` mot ${format(fore[pi])}` : ""}
          </span>
        </>
      ) : null}
      <table className="sr-only">
        <tbody>
          {serie.map((s) => (
            <tr key={s.fran}>
              <th scope="row">{dagNamn(s.fran, steg)}</th>
              <td>{format(s.varde)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
