import type { NwgPlagg } from "./types";

/**
 * Översättningen till New Waves `PUT /styles/{referens}/{produktnummer}`: referensen och JSON:en i fältet `data`.
 * Det här är den enda filen som ska ändras när vi sett ett exempel eller fått en teknisk beskrivning av API:et.
 *
 * Säkert, ur Robins beskrivning 1 december 2026: `source`, `shop` med `shopId`, `shopName`, `leagueId`, `leagueName`,
 * `teamId`, `teamName` (och valfritt `collectionId`, `collectionName`), `skus`, `prints` med `printFile`, `widthCm`,
 * `heightCm`, `technique` och `color`, `placements` och `addons`. Id:n får bara ha bokstäver och siffror.
 *
 * Antaget tills vi vet (frågorna 2–5 i docs/merch-api-plan.md):
 * - hur `skus` anger sina bilder (här: `images` med filnamn),
 * - hur ett tryck och en placeringsbild knyts till en färg (här: `garmentColor` med färgens kod),
 * - placeringsbildens fältnamn (här: `placementFile`),
 * - `technique` för vanligt tryck (här: "Transfer"; det enda kända värdet är "Knit"),
 * - vad en liga är för en breddklubb (här: klubbens idrott).
 */

export const NWG_KALLA = "NextWave";
export const NWG_BUTIKSNAMN = "Next Wave";
export const NWG_TEKNIK = "Transfer";
export const NWG_TRYCKFARG = "Fyrfärg";

const bara = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]/g, "");

/** Vårt id för designen hos klubben: bokstäver, siffror, punkt och understreck med enkla bindestreck emellan, högst 100 tecken. */
export function nwgReferens(clubId: string, designId: string, variant?: string): string {
  const del = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9._-]+/g, ".")
      .replace(/-{2,}/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "");
  const ref = [clubId, designId, variant ?? ""].map(del).filter(Boolean).join("-");
  return ref.length <= 100 ? ref : ref.slice(0, 100).replace(/[-.]+$/, "");
}

export const REFERENS = /^[A-Za-z0-9._]+(?:-[A-Za-z0-9._]+)*$/;

export type StilIn = {
  butik: string;
  klubb: { id: string; namn: string; idrott: string };
  kollektion?: { id: string; namn: string };
  plagg: NwgPlagg;
  farg: { kod: string; namn: string };
  /** Filnamnen som följer med i anropet. */
  tryckfil: string;
  placeringsfil: string;
  produktbilder: string[];
  breddCm: number;
  hojdCm: number;
};

/** SKU:erna produkten ska finnas i: plaggets alla storlekar i den valda färgen. */
export const nwgSkuer = (plagg: NwgPlagg, fargkod: string) => plagg.storlekar.filter((s) => plagg.skuer[`${fargkod}-${s.kod}`]).map((s) => `${plagg.nr}-${fargkod}-${s.kod}`);

/** JSON:en i fältet `data`. */
export function stilData(i: StilIn) {
  const liga = bara(i.klubb.idrott) || "Ovrigt";
  return {
    source: NWG_KALLA,
    shop: {
      shopId: i.butik,
      shopName: NWG_BUTIKSNAMN,
      leagueId: liga.toLowerCase(),
      leagueName: i.klubb.idrott || "Övrigt",
      teamId: bara(i.klubb.id).toLowerCase(),
      teamName: i.klubb.namn,
      ...(i.kollektion ? { collectionId: bara(i.kollektion.id).toLowerCase(), collectionName: i.kollektion.namn } : {}),
    },
    skus: nwgSkuer(i.plagg, i.farg.kod).map((sku) => ({ sku, images: i.produktbilder })),
    prints: [{ garmentColor: i.farg.kod, printFile: i.tryckfil, widthCm: i.breddCm, heightCm: i.hojdCm, technique: NWG_TEKNIK, color: NWG_TRYCKFARG }],
    placements: [{ garmentColor: i.farg.kod, placementFile: i.placeringsfil }],
    addons: [],
  };
}
