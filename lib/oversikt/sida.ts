import { kravRapport, type Rapport } from "./atkomst";
import { type DashFilter, klubbnamn } from "./dashboard";
import { adress, type Filter, filterFraga, type Fraga, filtretsPeriod, lasFilter } from "./filter";
import { artikelnamn, type Traff } from "./sok";

/** Det alla Översiktens sidor börjar med: filtret ur adressen, vem som tittar och på vilket bolag, och namnen på det valda. */
export type Sida = {
  rapport: Rapport;
  /** Filtret, med bolaget bara när det är ett annat än det man arbetar i. */
  filter: Filter;
  /** Samma filter för frågorna. */
  urval: DashFilter;
  klubbar: Traff[];
  artikel?: Traff;
  /** Adressen till en sida med filtret, eventuellt ändrat. */
  med: (sida: string, andra?: Parameters<typeof filterFraga>[1], extra?: Record<string, string | undefined>) => string;
};

export async function oversiktssida(fraga: Promise<Fraga> | Fraga, har: string): Promise<Sida & { q: Fraga }> {
  const q = await fraga;
  const f = lasFilter(q);
  // Hela adressen, också listans sökning och ordning, så att man kommer tillbaka hit efter inloggningen.
  const allt = new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (typeof v === "string" && v ? [[k, v.slice(0, 2000)]] : [])));
  const rapport = await kravRapport(adress(har, allt), f.bolag);
  const { bolag, eget } = rapport;
  const filter: Filter = { ...f, bolag: eget ? undefined : bolag.id };
  const [namn, artikel] = await Promise.all([klubbnamn(f.klubbar, bolag.id), f.artikel ? artikelnamn(bolag.id, f.artikel) : undefined]);
  return {
    q,
    rapport,
    filter,
    urval: { bolag: bolag.id, period: filtretsPeriod(f), klubbar: f.klubbar.length ? f.klubbar : undefined, kategori: f.kategori, sku: f.artikel, kalla: f.kalla, belopp: bolag.belopp },
    klubbar: f.klubbar.map((id) => ({ id, namn: namn.get(id) ?? id })),
    ...(f.artikel ? { artikel: { id: f.artikel, namn: artikel ?? f.artikel } } : {}),
    med: (sida, andra = {}, extra = {}) => {
      const u = filterFraga(filter, andra);
      for (const [k, v] of Object.entries(extra)) if (v) u.set(k, v);
      return adress(sida, u);
    },
  };
}

/** Ett värde ur adressen, eller undefined. */
export const en = (v: string | string[] | undefined, max = 80) => (typeof v === "string" ? v.trim().slice(0, max) || undefined : undefined);

/** Adressen till Excel-filen `vad` med samma filter, och listans egen sökning och läge. */
export const excelfil = (s: Pick<Sida, "med">, vad: string, lista: { q?: string; lage?: string } = {}) => s.med("/api/v1/craft/oversikt/excel", {}, { vad, ...lista });
