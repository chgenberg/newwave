"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type PrisAndring, sparaPriser } from "./actions";
import { minOk, type PrisFalt, prisOk, type PrisRad, PrisRader, tal } from "./PrisRader";

/** `tomt`: det som gäller utan pris i listan, när det inte är New Wave som sätter det (bolagets egna produkter och den stickade halsduken). */
type Rad = PrisRad & { pris: number | null; minQty: number; tomt?: string };

/** Prislistan: ett tomt pris betyder att New Wave sätter det. Bara ändrade rader sparas. */
export function Prislista({ rader, sida, standardMin }: { rader: Rad[]; sida: string; standardMin: number }) {
  const router = useRouter();
  const [falt, setFalt] = useState<Record<string, PrisFalt>>({});
  const [besked, setBesked] = useState<{ ok?: boolean; fel?: string } | null>(null);
  const [vantar, start] = useTransition();
  const perSku = new Map(rader.map((r) => [r.sku, r]));
  const nu = (r: Rad): PrisFalt => falt[r.sku] ?? { pris: r.pris === null ? "" : String(r.pris).replace(".", ","), min: String(r.minQty) };
  const satt = (r: Rad, f: Partial<PrisFalt>) => {
    setBesked(null);
    setFalt((v) => ({ ...v, [r.sku]: { ...nu(r), ...f } }));
  };
  const andringar = rader.flatMap((r): (PrisAndring & { ogiltig: boolean })[] => {
    const f = nu(r);
    const pris = f.pris.trim() === "" ? null : tal(f.pris);
    const minQty = f.min.trim() === "" ? standardMin : tal(f.min);
    // Minsta antal hör till priset i prislistan: utan pris finns inget att spara.
    if (pris === r.pris && (minQty === r.minQty || pris === null)) return [];
    return [{ sku: r.sku, pris, minQty, ogiltig: (pris !== null && !prisOk(pris)) || !minOk(minQty) }];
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
      <PrisRader rader={rader} falt={(sku) => nu(perSku.get(sku)!)} tomt={(sku) => ({ pris: perSku.get(sku)?.tomt ?? "New Wave" })} ogiltiga={ogiltiga} onAndra={(sku, f) => satt(perSku.get(sku)!, f)} />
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
