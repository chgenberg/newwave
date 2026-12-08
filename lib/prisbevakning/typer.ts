/**
 * Prisbevakningen: var Crafts (och sedan övriga New Wave-varumärkens) produkter säljs, i vilka länder, hos vilka
 * butiker och till vilket pris. En körning i veckan; varje pris sparas med källa och tidpunkt så att historiken byggs upp.
 */

/** Länderna i piloten. Koden är också Crafts egen landsdel i adressen (craftsportswear.com/sv). */
export const LANDER = {
  se: { namn: "Sverige", craft: "sv", valuta: "SEK", sprak: "sv-SE" },
  no: { namn: "Norge", craft: "no", valuta: "NOK", sprak: "nb-NO" },
  dk: { namn: "Danmark", craft: "dk", valuta: "DKK", sprak: "da-DK" },
  de: { namn: "Tyskland", craft: "de", valuta: "EUR", sprak: "de-DE" },
} as const;
export type Land = keyof typeof LANDER;
export const LAND_KODER = Object.keys(LANDER) as Land[];

/** En storlek av en artikel och färg, med sin EAN. */
export type Storlek = { ean: string; storlek: string };

/**
 * Crafts eget pris för artikeln i ett land: riktpriset tills Craft levererar sina rekommenderade priser. `pris` är det
 * ordinarie priset; har Craft själv kampanj står kampanjpriset i `kampanjpris`.
 */
export type CraftPris = { url: string; pris: number | null; valuta: string | null; iLager: boolean | null; kampanjpris?: number; /** När sidan lästes (ISO). */ last?: string };

/** En artikel och färg ur Crafts sortiment: nyckeln är artikelnumret med färgkod, t.ex. 1915291-999000. */
export type Produkt = {
  nyckel: string;
  varumarke: string;
  artikelnr: string;
  fargkod: string;
  namn: string;
  kategori: string;
  bild: string | null;
  storlekar: Storlek[];
  craft: Partial<Record<Land, CraftPris>>;
};

/** Varifrån ett pris kommer: sidans strukturerade data, sidans text (AI-läsning) eller en sökning/ett flöde. */
export type Kalla = "sida" | "sida-text" | "sok" | "flode";

/** Det som läses ur en produktsida. */
export type SidProdukt = {
  namn: string | null;
  sku: string | null;
  mpn: string | null;
  gtin: string[];
  varumarke: string | null;
  pris: number | null;
  ordinarie: number | null;
  valuta: string | null;
  iLager: boolean | null;
  bild: string | null;
  /** Varje erbjudande för sig, med sin egen sku/gtin när sidan anger det – så att rätt färg och storlek kan väljas. */
  erbjudanden: Erbjudande[];
  /** Priset kommer från ett samlat erbjudande (AggregateOffer, ofta lägsta priset över alla färger) och är osäkert. */
  samlat: boolean;
  /**
   * Hopsamlat ur sidans inbäddade JSON: där ligger också rekommenderade produkter, så en EAN här säger inte att sidan
   * handlar om artikeln.
   */
  inbaddad?: boolean;
};

export type Erbjudande = { pris: number; ordinarie: number | null; valuta: string | null; iLager: boolean | null; sku: string | null; gtin: string[]; samlat: boolean };
