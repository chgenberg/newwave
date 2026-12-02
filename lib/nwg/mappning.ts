import type { NwgPlagg } from "./types";

/**
 * Översättningen till New Waves `PUT /styles/{referens}/{produktnummer}`: referensen och JSON:en i fältet `data`.
 * Fälten följer Robins exempel och svar 2 december 2026 (docs/merch-api-plan.md, avsnitt 2):
 *
 * - `source` är namnet på vårt system. En referens som en gång laddats upp med ett `source` måste alltid ha det, så
 *   värdet här får aldrig ändras.
 * - `leagueId` är idrotten och `teamId` föreningen. Det är våra egna id:n i New Waves produktträd: bara a–z och
 *   siffror, och alltid samma id för samma förening. Noderna skapas när den första produkten laddas upp.
 * - `skus` är färgens alla storlekar. Produktbilderna anges en gång per färg, på färgens första SKU.
 * - `prints` har en rad per tryck, `placements` en placeringsbild per färg. Med `colorCode` gäller raden bara den
 *   färgen, utan gäller den alla. Det finns inget fält för vilken yta ett tryck hör till: placeringsbilden visar det.
 * - `technique` är "DTF" för tryck och "Knit" för stickat. `color` är tryckets färger som PMS-koder, eller "Fyrfärg".
 *
 * En klubbprodukt hos oss är ett plagg i en färg, så varje stil har en färg, ett tryck och en placeringsbild.
 */

export const NWG_KALLA = "NextWave";
export const NWG_BUTIKSNAMN = "Next Wave";
export const NWG_TEKNIK = "DTF";
/** Stickade produkter (halsduken): stickfilen som BMP, fransens färg i `color` och ingen placeringsbild. */
export const NWG_TEKNIK_STICKAT = "Knit";
/** Motiven har klubbens märke och färger i fyrfärg. */
export const NWG_TRYCKFARG = "Fyrfärg";

/** Id:n i New Waves produktträd: bara a–z och siffror. */
export const NWG_ID = /^[a-z0-9]+$/;

const bara = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]/g, "");

/** Ett id för produktträdet ur ett namn eller vårt eget id: "Spånga IS" och "spanga-is" blir "spangais". */
export const nwgId = (s: string) => bara(s).toLowerCase();

/**
 * Idrotter som är felstavade eller heter olika i klubbregistret. Namnet visas för Intersport och id:t görs av namnet,
 * så det rättas här – innan något laddats upp. Ett id som använts får aldrig ändras.
 */
const IDROTT: Record<string, string> = { Vollyboll: "Volleyboll", Triatthlon: "Triathlon", Övriga: "Övrigt" };

/** Klubbens idrott som liga i New Waves produktträd, t.ex. "fotboll" och "Fotboll". Klubbar utan idrott hamnar under Övrigt. */
export function nwgLiga(idrott: string): { id: string; namn: string } {
  const namn = IDROTT[idrott.trim()] ?? (idrott.trim() || "Övrigt");
  return { id: nwgId(namn) || "ovrigt", namn };
}

/** Vårt id för designen hos klubben: bokstäver, siffror, punkt och understreck med enkla bindestreck emellan, högst 100 tecken. */
export function nwgReferens(clubId: string, designId: string, variant?: string): string {
  const del = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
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
  const liga = nwgLiga(i.klubb.idrott);
  return {
    source: NWG_KALLA,
    shop: {
      shopId: i.butik,
      shopName: NWG_BUTIKSNAMN,
      leagueId: liga.id,
      leagueName: liga.namn,
      teamId: nwgId(i.klubb.id),
      teamName: i.klubb.namn,
      ...(i.kollektion ? { collectionId: nwgId(i.kollektion.id), collectionName: i.kollektion.namn } : {}),
    },
    // Bilderna står en gång per färg, på färgens första SKU, som i New Waves exempel.
    skus: nwgSkuer(i.plagg, i.farg.kod).map((sku, n): { sku: string; images?: string[] } => (n === 0 && i.produktbilder.length ? { sku, images: i.produktbilder } : { sku })),
    prints: [{ colorCode: i.farg.kod, printFile: i.tryckfil, widthCm: i.breddCm, heightCm: i.hojdCm, technique: NWG_TEKNIK, color: NWG_TRYCKFARG }],
    placements: [{ colorCode: i.farg.kod, file: i.placeringsfil }],
  };
}

/** Det i JSON:en som New Wave skulle neka: id:n med andra tecken än a–z och siffror, eller en produkt utan storlekar. */
export function kontrolleraData(d: ReturnType<typeof stilData>): string[] {
  const problem: string[] = [];
  for (const [falt, id] of [["leagueId", d.shop.leagueId], ["teamId", d.shop.teamId], ["shopId", d.shop.shopId]] as const) if (!NWG_ID.test(id)) problem.push(`${falt} "${id}" får bara ha bokstäverna a–z och siffror`);
  if (!d.shop.teamName.trim()) problem.push("Klubben saknar namn");
  return problem;
}
