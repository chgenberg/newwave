import Link from "next/link";
import { KALLA_NAMN } from "@/lib/forsaljning/rader";
import type { Rapport } from "@/lib/oversikt/atkomst";
import { adress, type Filter, filterFraga, filtretsPeriod, FORVAL } from "@/lib/oversikt/filter";
import { KATEGORI_NAMN, KATEGORIER } from "@/lib/oversikt/kategori";
import { PERIOD_NAMN, PERIODER, periodText, type PeriodVal } from "@/lib/oversikt/period";
import type { Traff } from "@/lib/oversikt/sok";
import { type Falt, FilterRuta } from "./Filter";

/**
 * Raderna med urvalet, lika på alla Översiktens sidor: perioden, rutan med resten av filtret, kategorierna, och det
 * valda som piller med kryss. Bara det som gäller på sidan (`falt`) visas; resten av filtret följer med i adressen.
 */
export function Urval({
  sida,
  filter,
  rapport,
  klubbar,
  artikel,
  falt,
  andra = {},
  utanPeriod,
  utanKategori,
  maxKlubbar,
  children,
}: {
  sida: string;
  filter: Filter;
  rapport: Pick<Rapport, "bolag" | "bolagen" | "eget">;
  klubbar: Traff[];
  artikel?: Traff;
  falt: Falt[];
  andra?: Record<string, string | undefined>;
  utanPeriod?: boolean;
  utanKategori?: boolean;
  maxKlubbar?: number;
  children?: React.ReactNode;
}) {
  const till = (a: Parameters<typeof filterFraga>[1]) => {
    const u = filterFraga(filter, a);
    for (const [k, v] of Object.entries(andra)) if (v) u.set(k, v);
    return adress(sida, u);
  };
  const valt: [string, string][] = [
    ...(rapport.eget ? [] : [[rapport.bolag.namn, till({ bolag: undefined, klubb: undefined, artikel: undefined })] as [string, string]]),
    ...(filter.period === "egen" && !utanPeriod ? [[periodText(filtretsPeriod(filter)), till({ period: FORVAL })] as [string, string]] : []),
    ...(filter.kalla && falt.includes("kalla") ? [[KALLA_NAMN[filter.kalla], till({ kalla: undefined })] as [string, string]] : []),
    ...(filter.artikel && falt.includes("artikel") ? [[artikel?.namn ?? filter.artikel, till({ artikel: undefined })] as [string, string]] : []),
    ...(falt.includes("klubb") ? filter.klubbar.slice(0, 8).map((k): [string, string] => [klubbar.find((x) => x.id === k)?.namn ?? k, till({ klubb: filter.klubbar.filter((x) => x !== k).join(",") || undefined })]) : []),
    ...(falt.includes("klubb") && filter.klubbar.length > 8 ? [[`${filter.klubbar.length - 8} klubbar till`, till({ klubb: undefined })] as [string, string]] : []),
  ];
  return (
    <>
      <div className="m-verktyg justify-between">
        {utanPeriod ? (
          <span />
        ) : (
          <nav className="m-filter" aria-label="Period">
            {PERIODER.map((v: PeriodVal) => (
              <Link key={v} href={till({ period: v })} scroll={false} aria-current={filter.period === v ? "page" : undefined}>
                {PERIOD_NAMN[v]}
              </Link>
            ))}
          </nav>
        )}
        <div className="m-verktyg">
          {children}
          <FilterRuta {...(falt.length === 1 && falt[0] === "datum" ? { knapp: "Datum", titel: "Datum" } : {})} sida={sida} filter={filter} falt={falt} valdaKlubbar={klubbar} valdArtikel={artikel} bolagen={rapport.bolagen} bolag={rapport.bolag.id} andra={andra} maxKlubbar={maxKlubbar} />
        </div>
      </div>
      {utanKategori ? null : (
        <nav className="m-val max-md:-mx-4 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 max-md:py-px max-md:[&>a]:shrink-0 [scrollbar-width:none]" aria-label="Kategori">
          <Link href={till({ kategori: undefined })} scroll={false} aria-current={!filter.kategori ? "page" : undefined}>
            Alla
          </Link>
          {KATEGORIER.filter((k) => k !== "ovrigt" || filter.kategori === k).map((k) => (
            <Link key={k} href={till({ kategori: k })} scroll={false} aria-current={filter.kategori === k ? "page" : undefined}>
              {KATEGORI_NAMN[k]}
            </Link>
          ))}
        </nav>
      )}
      {valt.length ? (
        <nav className="m-val" aria-label="Valt filter">
          {valt.map(([namn, href]) => (
            <Link key={`${namn}${href}`} href={href} scroll={false} aria-current="page" aria-label={`Ta bort ${namn}`}>
              {namn} ×
            </Link>
          ))}
        </nav>
      ) : null}
    </>
  );
}
