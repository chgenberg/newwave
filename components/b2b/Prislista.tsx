"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type PrisAndring, sparaPriser } from "./actions";

type Rad = { sku: string; namn: string; foto?: string; pris: number | null; minQty: number };
type Falt = { pris: string; min: string };

const KOLUMNER = "sm:grid-cols-[56px_minmax(0,1fr)_150px_130px]";
const tal = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

/** Prislistan: ett tomt pris betyder att New Wave sätter det. Bara ändrade rader sparas. */
export function Prislista({ rader, sida, standardMin }: { rader: Rad[]; sida: string; standardMin: number }) {
  const router = useRouter();
  const [falt, setFalt] = useState<Record<string, Falt>>({});
  const [besked, setBesked] = useState<{ ok?: boolean; fel?: string } | null>(null);
  const [vantar, start] = useTransition();
  const nu = (r: Rad): Falt => falt[r.sku] ?? { pris: r.pris === null ? "" : String(r.pris).replace(".", ","), min: String(r.minQty) };
  const satt = (r: Rad, f: Partial<Falt>) => {
    setBesked(null);
    setFalt((v) => ({ ...v, [r.sku]: { ...nu(r), ...f } }));
  };
  const andringar = rader.flatMap((r): (PrisAndring & { ogiltig: boolean })[] => {
    const f = nu(r);
    const pris = f.pris.trim() === "" ? null : tal(f.pris);
    const minQty = f.min.trim() === "" ? standardMin : tal(f.min);
    // Minsta antal hör till priset i prislistan: utan pris finns inget att spara.
    if (pris === r.pris && (minQty === r.minQty || pris === null)) return [];
    return [{ sku: r.sku, pris, minQty, ogiltig: (pris !== null && !(pris > 0 && pris <= 100_000)) || !(Number.isInteger(minQty) && minQty >= 1 && minQty <= 10_000) }];
  });
  const ogiltiga = new Set(andringar.filter((a) => a.ogiltig).map((a) => a.sku));
  const spara = () =>
    start(async () => {
      const r = await sparaPriser(andringar.map(({ sku, pris, minQty }) => ({ sku, pris, minQty })), sida);
      if ("fel" in r) return setBesked({ fel: r.fel });
      setBesked({ ok: true });
      router.refresh();
    });
  return (
    <section className="m-kort m-lista">
      <div className={`m-rad m-th hidden sm:grid ${KOLUMNER}`}>
        <span />
        <span>Produkt</span>
        <span>À-pris exkl. moms</span>
        <span>Minsta antal</span>
      </div>
      <ul>
        {rader.map((r) => (
          <li key={r.sku} className={`m-rad grid-cols-[56px_minmax(0,1fr)] gap-y-2 py-3 ${KOLUMNER}`}>
            <span className="m-bild h-14 w-14">
              {/* eslint-disable-next-line @next/next/no-img-element -- produktfoto */}
              {r.foto ? <img src={r.foto} alt="" loading="lazy" /> : null}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{r.namn}</span>
              <span className="m-dam font-[family-name:var(--m-mono)] text-[12px]">{r.sku}</span>
            </span>
            <span className="col-span-2 grid grid-cols-2 gap-2 sm:contents">
              <label className="grid min-w-0 gap-1">
                <span className="m-oga-utan sm:hidden">À-pris exkl. moms</span>
                <input inputMode="decimal" value={nu(r).pris} placeholder="New Wave" aria-label={`À-pris för ${r.namn}, kronor exklusive moms`} aria-invalid={ogiltiga.has(r.sku)} onChange={(e) => satt(r, { pris: e.target.value })} className="m-in w-full min-w-0 tabular-nums" />
              </label>
              <label className="grid min-w-0 gap-1">
                <span className="m-oga-utan sm:hidden">Minsta antal</span>
                <input inputMode="numeric" value={nu(r).min} aria-label={`Minsta antal för ${r.namn}`} aria-invalid={ogiltiga.has(r.sku)} onChange={(e) => satt(r, { min: e.target.value })} className="m-in w-full min-w-0 tabular-nums" />
              </label>
            </span>
            {ogiltiga.has(r.sku) ? <p className="m-fel col-span-full">Priset ska vara över 0 kr och antalet ett heltal från 1.</p> : null}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--m-line)] px-6 py-4">
        {besked?.fel ? (
          <p role="alert" className="m-fel mr-auto">
            {besked.fel}
          </p>
        ) : besked?.ok && !andringar.length ? (
          <p role="status" className="m-dam mr-auto">
            Sparat.
          </p>
        ) : null}
        <button type="button" className="m-knapp" disabled={vantar || !andringar.length || ogiltiga.size > 0} onClick={spara}>
          {vantar ? "Sparar…" : andringar.length > 1 ? `Spara ${andringar.length} priser` : "Spara"}
        </button>
      </div>
    </section>
  );
}
