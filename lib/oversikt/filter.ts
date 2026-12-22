import { isKalla, KALLA_NAMN, type Kalla, type Period } from "@/lib/forsaljning/rader";
import { isKategori, KATEGORI_NAMN, type Kategori } from "./kategori";
import { egenPeriod, giltigDag, isPeriodVal, period, PERIOD_NAMN, periodText, type PeriodVal } from "./period";

/**
 * Översiktens filter, som ligger i adressen: samma filter på varje sida under Översikt och i Excel. Allt i adressen
 * prövas här; ett värde som inte går att läsa räknas som att det inte står där.
 */
export type Filter = {
  period: PeriodVal | "egen";
  /** Egna datum, båda med. */
  fran?: string;
  till?: string;
  klubbar: string[];
  kategori?: Kategori;
  artikel?: string;
  kalla?: Kalla;
  /** Ett annat bolag än det man arbetar i. Vilka man får se avgörs i ./atkomst.ts. */
  bolag?: string;
};

/** Perioden när adressen inte säger något. */
export const FORVAL: PeriodVal = "30";

/** Så många klubbar (eller bolag) går att ställa bredvid varandra. */
export const MAX_JAMFOR = 5;

export type Fraga = Record<string, string | string[] | undefined>;

const KLUBB = /^[a-z0-9-]{1,120}$/;
const en = (v: unknown) => (typeof v === "string" ? v.trim() || undefined : undefined);
/** Klubbarna i adressen, åtskilda med komma. */
export const klubblista = (v: unknown, max = 50): string[] => [...new Set((en(v) ?? "").slice(0, 8000).split(",").filter((k) => KLUBB.test(k)))].slice(0, max);

export function lasFilter(q: Fraga): Filter {
  const [fran, till] = [en(q.fran), en(q.till)];
  const egen = giltigDag(fran) && giltigDag(till);
  const p = en(q.period);
  const kategori = en(q.kategori);
  const kalla = en(q.kalla);
  const bolag = en(q.bolag);
  return {
    period: egen ? "egen" : isPeriodVal(p) ? p : FORVAL,
    ...(egen ? { fran, till } : {}),
    klubbar: klubblista(q.klubb),
    ...(isKategori(kategori) ? { kategori } : {}),
    ...(en(q.artikel) ? { artikel: en(q.artikel)!.slice(0, 120) } : {}),
    ...(isKalla(kalla) ? { kalla } : {}),
    ...(bolag && /^[a-z0-9-]{1,60}$/.test(bolag) ? { bolag } : {}),
  };
}

/** Ur en adress, för API:erna. */
export const filterUr = (u: URLSearchParams) => lasFilter(Object.fromEntries(u));

export const filtretsPeriod = (f: Filter, nu = new Date()): Period => (f.period === "egen" ? egenPeriod(f.fran!, f.till!) : period(f.period, nu));

/** Filtret som adressens frågedel, med `andra` ändrat eller (undefined) borttaget. Förvalen står inte med. */
export function filterFraga(f: Filter, andra: Partial<Record<keyof Filter | "klubb", string | undefined>> = {}): URLSearchParams {
  const nu: Record<string, string | undefined> = {
    period: f.period === "egen" || f.period === FORVAL ? undefined : f.period,
    fran: f.fran,
    till: f.till,
    klubb: f.klubbar.join(",") || undefined,
    kategori: f.kategori,
    artikel: f.artikel,
    kalla: f.kalla,
    bolag: f.bolag,
    ...andra,
  };
  // En vald period ersätter egna datum, och egna datum perioden.
  if ("period" in andra) (nu.fran = undefined), (nu.till = undefined), (nu.period = andra.period === FORVAL ? undefined : andra.period);
  const u = new URLSearchParams();
  for (const k of ["period", "fran", "till", "klubb", "kategori", "artikel", "kalla", "bolag"]) if (nu[k]) u.set(k, nu[k]!);
  return u;
}

export const adress = (sida: string, u: URLSearchParams) => (u.size ? `${sida}?${u}` : sida);

/** Filtret i ord, för rubriken i Excel. `nu` är för det som inte gäller en period, utan läget i dag. */
export function filterText(f: Filter, namn: { klubbar?: Map<string, string>; bolag?: string; nu?: boolean } = {}): string {
  const p = filtretsPeriod(f);
  return [
    namn.bolag,
    namn.nu ? "" : f.period === "egen" ? periodText(p) : `${PERIOD_NAMN[f.period]} (${periodText(p)})`,
    f.klubbar.map((k) => namn.klubbar?.get(k) ?? k).join(", "),
    f.kategori ? KATEGORI_NAMN[f.kategori] : "",
    f.artikel,
    f.kalla ? KALLA_NAMN[f.kalla] : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
