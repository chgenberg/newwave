"use client";

import { useState, useTransition } from "react";
import type { Villkor } from "@/lib/b2b/order";
import { sparaBolagetsVillkor } from "./actions";
import { minOk, tal } from "./PrisRader";

/** Villkoren för bolagets beställningar. `mejl`: är mejl inställt på servern, så att beskeden kan skickas? */
export function VillkorForm({ v, mejl }: { v: Villkor; mejl: boolean }) {
  const [text, setText] = useState(v.villkor);
  const [min, setMin] = useState(String(v.minQty));
  const [rabatt, setRabatt] = useState(String(Math.round(v.rabatt * 10_000) / 100).replace(".", ","));
  const [over, setOver] = useState(v.godkannOver ? String(v.godkannOver).replace(".", ",") : "");
  const [epost, setEpost] = useState(v.beskedEpost);
  const [mejla, setMejla] = useState(v.mejlaKund);
  const [besked, setBesked] = useState<{ ok?: boolean; fel?: string } | null>(null);
  const [vantar, start] = useTransition();
  const andra = <T,>(satt: (x: T) => void) => (x: T) => {
    setBesked(null);
    satt(x);
  };
  const minN = tal(min);
  const rabattN = rabatt.trim() ? tal(rabatt) : 0;
  const overN = over.trim() ? tal(over) : 0;
  const ok = text.trim() && minOk(minN) && rabattN >= 0 && rabattN < 100 && overN >= 0;
  const spara = () =>
    start(async () => {
      const r = await sparaBolagetsVillkor({ villkor: text, minQty: minN, rabatt: rabattN, godkannOver: overN, beskedEpost: epost, mejlaKund: mejla });
      setBesked("fel" in r ? { fel: r.fel } : { ok: true });
    });
  return (
    <section className="m-kort grid max-w-[760px] gap-5 p-6">
      <div className="m-falt">
        <label htmlFor="vk-text">Villkor vid bekräftelsen</label>
        <textarea id="vk-text" rows={6} value={text} maxLength={8000} onChange={(e) => andra(setText)(e.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="m-falt">
          <label htmlFor="vk-min">Minsta antal per produkt</label>
          <input id="vk-min" inputMode="numeric" value={min} aria-invalid={!minOk(minN)} onChange={(e) => andra(setMin)(e.target.value)} />
        </div>
        <div className="m-falt">
          <label htmlFor="vk-rabatt">Rabatt på shoppens pris, %</label>
          <input id="vk-rabatt" inputMode="decimal" value={rabatt} aria-invalid={!(rabattN >= 0 && rabattN < 100)} onChange={(e) => andra(setRabatt)(e.target.value)} />
        </div>
        <div className="m-falt">
          <label htmlFor="vk-over">Godkänns av er över, kr</label>
          <input id="vk-over" inputMode="decimal" value={over} placeholder="Alltid" aria-invalid={!(overN >= 0)} onChange={(e) => andra(setOver)(e.target.value)} />
        </div>
      </div>
      {mejl ? (
        <div className="grid gap-3">
          <div className="m-falt">
            <label htmlFor="vk-epost">Mejla när en order väntar på godkännande</label>
            <input id="vk-epost" value={epost} placeholder="De som får godkänna" autoComplete="off" onChange={(e) => andra(setEpost)(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={mejla} onChange={(e) => andra(setMejla)(e.target.checked)} />
            Mejla beställaren när ordern godkänns eller ska rättas
          </label>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {besked?.fel ? (
          <p role="alert" className="m-fel mr-auto">
            {besked.fel}
          </p>
        ) : besked?.ok ? (
          <p role="status" className="m-dam mr-auto">
            Sparat.
          </p>
        ) : null}
        <button type="button" className="m-knapp" disabled={vantar || !ok} onClick={spara}>
          {vantar ? "Sparar…" : "Spara"}
        </button>
      </div>
    </section>
  );
}
