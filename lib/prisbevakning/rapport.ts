import { allaPriser, butiker } from "./db";
import { LANDER, type Land } from "./typer";

/**
 * Rapportens rader, för Excel och för sidan i plattformen: det senaste priset per artikel, butik och land, med
 * riktpriset (Crafts eget ordinarie pris i landet), avvikelsen, priset i euro, förändringen sedan förra körningen,
 * historiken – och alltid länken till sidan där priset hittades och källan.
 */

/** ECB:s dagliga referenskurser (euro per valuta). Utan svar räknas inget om till euro. */
let kurser: Promise<Record<string, number>> | null = null;
export function eurKurser(): Promise<Record<string, number>> {
  kurser ??= fetch("https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml", { signal: AbortSignal.timeout(15_000) })
    .then((r) => r.text())
    .then((x) => ({ EUR: 1, ...Object.fromEntries([...x.matchAll(/currency='([A-Z]{3})' rate='([\d.]+)'/g)].map((m) => [m[1], Number(m[2])])) }))
    .catch(() => ({ EUR: 1 }));
  return kurser;
}

export type Rad = {
  nyckel: string;
  varumarke: string;
  artikelnr: string;
  fargkod: string;
  produkt: string;
  kategori: string;
  ean: string;
  land: Land;
  landNamn: string;
  butikId: string;
  butik: string;
  egen: boolean;
  pris: number;
  valuta: string;
  ordinarie: number | null;
  kampanj: boolean;
  riktpris: number | null;
  avvikelse: number | null;
  prisEur: number | null;
  iLager: boolean | null;
  matchat: string;
  osaker: boolean;
  kalla: string;
  url: string;
  senast: string;
  forandring: number | null;
  historik: { tid: string; pris: number }[];
};

const KALLA: Record<string, string> = { sida: "Butikens produktsida", "sida-text": "Butikens produktsida (text)", sok: "Sökning", flode: "Produktflöde" };
export const MATCHNING: Record<string, string> = { ean: "EAN", artnr: "Artikelnr + färg", artikel: "Artikelnr (färg ej bekräftad)", craft: "Crafts egen sida" };

export async function rapportRader(): Promise<Rad[]> {
  const [priser, kurs] = await Promise.all([allaPriser(), eurKurser()]);
  // Priserna per artikel, butik och sida, i tidsordning (frågan sorterar på tid).
  const perArtikel = new Map<string, Map<string, typeof priser>>();
  for (const p of priser) {
    const k = `${p.produkt}|${p.butik}|${p.land}`;
    const sidor = perArtikel.get(k) ?? perArtikel.set(k, new Map()).get(k)!;
    (sidor.get(p.url) ?? sidor.set(p.url, []).get(p.url)!).push(p);
  }
  // Har butiken artikeln på flera sidor (t.ex. en sida per färg) gäller den säkraste: säkert pris före osäkert, EAN
  // före artikelnummer, sedan den senast lästa.
  const RANG: Record<string, number> = { craft: 0, ean: 0, artnr: 1, artikel: 2 };
  const basta = (sidor: Map<string, typeof priser>) =>
    [...sidor.values()].sort((a, b) => {
      const x = a.at(-1)!, y = b.at(-1)!;
      return Number(x.osaker) - Number(y.osaker) || (RANG[x.matchat] ?? 3) - (RANG[y.matchat] ?? 3) || new Date(y.tid).getTime() - new Date(x.tid).getTime();
    })[0];
  const ut: Rad[] = [];
  for (const sidor of perArtikel.values()) {
    const lista = basta(sidor);
    const sista = lista.at(-1)!;
    const korningar = [...new Set(lista.map((x) => x.korning))];
    const forraKorning = korningar.at(-2);
    const forra = forraKorning ? lista.filter((x) => x.korning === forraKorning).at(-1) : undefined;
    const pris = Number(sista.pris);
    const c = sista.craft[sista.land];
    const riktpris = c?.pris && c.valuta?.toUpperCase() === sista.valuta.toUpperCase() ? c.pris : null;
    const egen = sista.matchat === "craft";
    ut.push({
      nyckel: sista.produkt,
      varumarke: sista.varumarke,
      artikelnr: sista.artikelnr,
      fargkod: sista.fargkod,
      produkt: sista.namn,
      kategori: sista.kategori,
      ean: sista.storlekar.map((s) => s.ean).join(", "),
      land: sista.land,
      landNamn: LANDER[sista.land]?.namn ?? sista.land,
      butikId: sista.butik,
      butik: sista.butiknamn,
      egen,
      pris,
      valuta: sista.valuta,
      ordinarie: sista.ordinarie ? Number(sista.ordinarie) : null,
      kampanj: !!sista.ordinarie && Number(sista.ordinarie) > pris,
      riktpris,
      avvikelse: riktpris ? (pris - riktpris) / riktpris : null,
      prisEur: kurs[sista.valuta.toUpperCase()] ? pris / kurs[sista.valuta.toUpperCase()] : null,
      iLager: sista.i_lager,
      matchat: MATCHNING[sista.matchat] ?? sista.matchat,
      osaker: sista.osaker,
      kalla: egen ? "Crafts webbshop" : (KALLA[sista.kalla] ?? sista.kalla),
      url: sista.url,
      senast: new Date(sista.tid).toISOString(),
      forandring: forra ? (pris - Number(forra.pris)) / Number(forra.pris) : null,
      historik: lista.map((x) => ({ tid: new Date(x.tid).toISOString(), pris: Number(x.pris) })),
    });
  }
  return ut.sort((a, b) => a.produkt.localeCompare(b.produkt, "sv") || a.land.localeCompare(b.land) || Number(b.egen) - Number(a.egen) || a.pris - b.pris);
}

export type ButikRad = { land: string; butik: string; doman: string; status: string; metod: string; anteckning: string };
export async function butikRader(): Promise<ButikRad[]> {
  const STATUS: Record<string, string> = { ok: "Läst", blockerad: "Blockerad", "ej-nadd": "Gick inte att nå", "inga-traffar": "Inga träffar", okand: "Inte körd än", avstangd: "Avstängd" };
  return (await butiker()).map((b) => ({ land: LANDER[b.land]?.namn ?? b.land, butik: b.namn, doman: b.doman, status: STATUS[b.status] ?? b.status, metod: b.kalla === "craft" ? "Crafts katalog" : b.marke?.startsWith("sitemap:") ? "Butikens sitemap" : b.marke ? "Craft-sidan" : "Sökning på artikelnr", anteckning: b.anteckning }));
}
