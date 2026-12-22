"use client";

import { useId, useState } from "react";
import { Kryss } from "@/components/newwave/mall/Ruta";
import { MAX_TEXT } from "@/components/poc/craft/variants";
import type { Svar } from "@/app/newwave/craft/register/actions";
import { LAND_NAMN, LANDER, type RegKlubb, type RegStatus, STATUS_NAMN, TYP_NAMN, TYPER } from "@/lib/register/typer";

/** Klubbregistrets delar som flera rutor använder: fälten, färgerna, läget och beskedet efter en åtgärd. */

const LAGESFARG: Record<RegStatus, string> = { ny: "m-gul", godkand: "m-gron", andrad: "m-orange", avvisad: "m-rod" };
export const Lage = ({ status }: { status: RegStatus }) => <span className={`m-marke ${LAGESFARG[status]}`}>{STATUS_NAMN[status]}</span>;

export function Besked({ s }: { s: Svar }) {
  if (!s) return null;
  return "fel" in s ? (
    <p role="alert" className="m-fel">
      {s.fel}
    </p>
  ) : (
    <p role="status" className="m-dam">
      {s.ok}
    </p>
  );
}

export function Falt({ namn, etikett, varde, typ = "text", lista, kravs, hogst }: { namn: string; etikett: string; varde?: string; typ?: string; kravs?: boolean; hogst?: number; lista?: { v: string; t: string }[] }) {
  const id = useId();
  return (
    <div className="m-falt">
      <label htmlFor={id}>{etikett}</label>
      {lista ? (
        <select id={id} name={namn} defaultValue={varde}>
          {lista.map((o) => (
            <option key={o.v} value={o.v}>
              {o.t}
            </option>
          ))}
        </select>
      ) : (
        <input id={id} name={namn} type={typ} defaultValue={varde} autoComplete="off" required={kravs} maxLength={hogst} />
      )}
    </div>
  );
}

/** Klubbens färger: en ruta per färg att klicka på, och en plusknapp. Skickas som `farger`. */
export function Fargfalt({ varde = [] }: { varde?: string[] }) {
  const [farger, setFarger] = useState(varde.slice(0, 4));
  return (
    <div className="m-falt" role="group" aria-label="Färger">
      <span className="m-falt-namn">Färger</span>
      <input type="hidden" name="farger" value={farger.join(" ")} />
      <div className="flex min-h-11 flex-wrap items-center gap-2">
        {farger.map((f, i) => (
          <span key={i} className="flex items-center gap-1 rounded-full py-1 pl-1 pr-2 shadow-[inset_0_0_0_1px_var(--m-line-2)]">
            <label className="flex cursor-pointer items-center gap-2">
              <span className="relative h-8 w-8 overflow-hidden rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: f }}>
                <input type="color" value={f} aria-label={`Färg ${i + 1}`} onChange={(e) => setFarger((l) => l.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)))} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
              </span>
              <span className="font-mono text-[12.5px]">{f}</span>
            </label>
            <button type="button" aria-label={`Ta bort färg ${i + 1}`} onClick={() => setFarger((l) => l.filter((_, j) => j !== i))} className="grid h-7 w-7 place-items-center rounded-full text-[var(--m-muted)] hover:bg-[var(--m-hov)] [&>svg]:h-3 [&>svg]:w-3">
              <Kryss />
            </button>
          </span>
        ))}
        {farger.length < 4 ? (
          <button type="button" onClick={() => setFarger((l) => [...l, l.length ? "#FFFFFF" : "#111111"])} className="m-knapp-tyst m-liten">
            Lägg till färg
          </button>
        ) : null}
      </div>
    </div>
  );
}

const TYPLISTA = TYPER.map((t) => ({ v: t, t: TYP_NAMN[t] }));
const LANDLISTA = LANDER.map((l) => ({ v: l, t: LAND_NAMN[l] }));

/** Klubbens uppgifter: samma fält för en ny klubb och för en som ändras. */
export function Uppgifter({ k }: { k?: RegKlubb }) {
  return (
    <>
      <Falt namn="namn" etikett="Namn" varde={k?.namn} kravs />
      <div className="grid grid-cols-2 gap-4">
        <Falt namn="smeknamn" etikett="Smeknamn" varde={k?.smeknamn} hogst={MAX_TEXT} />
        <Falt namn="kortnamn" etikett="Förkortning" varde={k?.kortnamn} hogst={MAX_TEXT} />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Falt namn="typ" etikett="Typ" varde={k?.typ ?? "klubb"} lista={TYPLISTA} />
        <Falt namn="land" etikett="Land" varde={k?.land ?? "SE"} lista={LANDLISTA} />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Falt namn="sport" etikett="Sport" varde={k?.sport} />
        <Falt namn="ort" etikett="Ort" varde={k?.ort} />
      </div>
      <Fargfalt varde={k?.farger} />
      <div className="grid grid-cols-2 gap-4">
        <Falt namn="typsnitt_rubrik" etikett="Typsnitt, namnet" varde={k?.typsnitt?.heading} />
        <Falt namn="typsnitt_brod" etikett="Typsnitt, övrigt" varde={k?.typsnitt?.body} />
      </div>
      <Falt namn="webb" etikett="Webbplats" varde={k?.webb} typ="url" />
    </>
  );
}
