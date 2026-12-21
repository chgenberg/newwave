"use client";

export type PrisRad = { sku: string; namn: string; foto?: string };
export type PrisFalt = { pris: string; min: string };

const KOLUMNER = "sm:grid-cols-[56px_minmax(0,1fr)_150px_130px]";
/** Ett tal som det skrivs: "1 250,50". */
export const tal = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));
export const prisOk = (pris: number) => pris > 0 && pris <= 100_000;
export const minOk = (n: number) => Number.isInteger(n) && n >= 1 && n <= 10_000;

/** Produkterna med ett fält för à-priset och ett för minsta antalet. `tomt`: det som gäller när priset är tomt. */
export function PrisRader({ rader, falt, tomt, ogiltiga, onAndra }: { rader: PrisRad[]; falt: (sku: string) => PrisFalt; tomt: (sku: string) => { pris: string; min?: string }; ogiltiga: Set<string>; onAndra: (sku: string, f: Partial<PrisFalt>) => void }) {
  return (
    <>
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
                <input inputMode="decimal" value={falt(r.sku).pris} placeholder={tomt(r.sku).pris} aria-label={`À-pris för ${r.namn}, kronor exklusive moms`} aria-invalid={ogiltiga.has(r.sku)} onChange={(e) => onAndra(r.sku, { pris: e.target.value })} className="m-in w-full min-w-0 tabular-nums" />
              </label>
              <label className="grid min-w-0 gap-1">
                <span className="m-oga-utan sm:hidden">Minsta antal</span>
                <input inputMode="numeric" value={falt(r.sku).min} placeholder={tomt(r.sku).min} aria-label={`Minsta antal för ${r.namn}`} aria-invalid={ogiltiga.has(r.sku)} onChange={(e) => onAndra(r.sku, { min: e.target.value })} className="m-in w-full min-w-0 tabular-nums" />
              </label>
            </span>
            {ogiltiga.has(r.sku) ? <p className="m-fel col-span-full">Priset ska vara över 0 kr och antalet ett heltal från 1.</p> : null}
          </li>
        ))}
      </ul>
    </>
  );
}
