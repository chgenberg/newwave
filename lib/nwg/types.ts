/**
 * Kontraktet för kopplingen mot New Waves Merch API. Vi hämtar blankplaggen därifrån och förbereder produkter (stilar)
 * med tryckfiler, placeringsbild och produktbilder. New Wave sköter priser, shoppar, ordrar och tryckeriet.
 * Se docs/merch-api-plan.md och docs/produktplan.md.
 *
 * Uppladdningen är avstängd tills `NWG_SEND` sätts: allt byggs och kontrolleras som om det skulle skickas, men inget
 * lämnar oss. `NWG_SEND=dryrun` släpper bara igenom New Waves kontroll, `NWG_SEND=1` också uppladdningen.
 */

/** Vinklarna i New Waves produktfoton, med våra namn. */
export type Vinkel = "fram" | "bak" | "vanster" | "hoger";
export const VINKLAR: Vinkel[] = ["fram", "bak", "vanster", "hoger"];
/** API:ets `angle` → vår vinkel. Närbilder (`closeup1`) används inte. */
export const VINKEL_AV: Record<string, Vinkel | undefined> = { front: "fram", back: "bak", left: "vanster", right: "hoger" };

/** En ruta i andelar (0–1) av något: av bilden, eller av plaggets ruta i en vy. x åt höger, y nedåt. */
export type Ruta = { x: number; y: number; w: number; h: number };

/** Ett produktfoto i en färg och en vinkel, som det ligger i sortimentet. */
export type NwgBild = {
  /** New Waves adress till förhandsbilden (750 × 1 000 eller 800 × 1 000). Originalet har `/original/` i stället för `/preview/`. */
  url: string;
  /** Bildens mått i bildpunkter (förhandsbildens). */
  bredd: number;
  hojd: number;
  /** Plaggets ruta i bilden: allt som inte är den vita bottnen. */
  ruta: Ruta;
  /** Måttlinjen ur API:et, om bilden har en: plaggets längd i cm mellan (x, y) och (x2, y2), i andelar av bilden. */
  matt?: { x: number; y: number; x2: number; y2: number; langdCm: number };
  /** New Waves rekommenderade tryckyta i bilden, om den har en (den första av typen `preffered`). */
  yta?: Ruta;
  /** Alla ytor New Wave ritat in i bilden, med sin typ. Saknas i ett sortiment som synkats före 2 december 2026. */
  ytor?: NwgBildyta[];
};

/**
 * En yta som New Wave ritat in i ett produktfoto, i andelar av bilden. Typen avgör vad den betyder (Robin, 2 december
 * 2026): "rekommenderad" (`preffered` i API:et) är ett förslag och ingen gräns, "grans" (`constrained`) är en gräns
 * som trycket måste ligga innanför, och "ejtryck" (`nonPrintable`) är en yta där det inte går att trycka, t.ex. en
 * dragkedja eller knappar. `not` är kommentaren efter understrecket i API:ets typ, t.ex. "Left chest".
 */
export type NwgBildyta = Ruta & { typ: "rekommenderad" | "grans" | "ejtryck"; not?: string };

export type NwgFarg = {
  /** Färgens kod i SKU:n, t.ex. "100". */
  kod: string;
  /** New Waves namn, t.ex. "White". Kan saknas i deras data; då är det koden. */
  namn: string;
  /** Plaggets färg uppmätt i fotot framifrån, i sRGB. */
  hex: string;
  /**
   * Färgen som den mättes före 2 december 2026: fotots värden utan omräkning från Adobe RGB. Klubbprodukter skapade
   * dessförinnan har det här värdet sparat som plaggets färg, och hittar sin färg genom det.
   */
  hexForut?: string;
  bilder: Partial<Record<Vinkel, NwgBild>>;
};

export type NwgStorlek = { kod: string; namn: string };

/** Ett blankplagg ur `GET /garments`: alla dess färger och storlekar. */
export type NwgPlagg = {
  /** Blankplaggets produktnummer, t.ex. "3410010". */
  nr: string;
  namn: string;
  farger: NwgFarg[];
  /** I New Waves ordning, minst först. */
  storlekar: NwgStorlek[];
  /** `applicationAreas` ur API:et: Chest, Back, LeftChest, RightChest, LeftArm, RightArm … */
  ytor: string[];
  /** SKU:erna som finns, som "färgkod-storlekskod" → gtin. En färg behöver inte finnas i alla storlekar. */
  skuer: Record<string, string>;
};

/** Sortimentet som det sparas efter en synk (.data/nwg/sortiment.json). */
export type NwgSortiment = { v: 1; synkadAt: string; plagg: NwgPlagg[] };

/** En tryckyta på ett plagg, i andelar av plaggets ruta i vyn. Ur lib/nwg/plagg.json. */
export type NwgZon = Ruta & {
  /** "vanster", "hoger", "mitt", "rygg", "arm-v", "arm-h". */
  id: string;
  /** "Vänster bröst", "Mitt på bröstet" … */
  yta: string;
  vy: Vinkel;
  /** Var ytan kommer ifrån: New Waves egen ("api"), lånad av ett annat plagg, speglad ("härledd") eller vårt förslag. */
  kalla: "api" | "lånad" | "härledd" | "förslag";
  /** Ytans mått i cm; null när plagget saknar mått (juniorplaggen). */
  breddCm: number | null;
  hojdCm: number | null;
  /** Bildgranskarens besked om ytan: ligger den fri från snören, dragkedja, ficka och sömmar? */
  granskad?: { godkand: boolean; motivering: string };
  /**
   * Ytan är högre än New Waves rekommenderade: bredden och läget är deras, höjden är utökad till vårt tak för
   * bröstmärket (lib/nwg/bas.ts). Trycket läggs då överst i ytan.
   */
  utokad?: boolean;
  /**
   * Huvans snören hänger över ytan (brösttrycket på en hoodie): plagget trycks med snörena undanlagda, och i bilden
   * läggs de tillbaka ovanpå trycket (lib/nwg/snoren.ts). Snörena är då inget hinder för ytan.
   */
  snorenOvanpa?: boolean;
};

/** Något ett tryck inte får ligga över (snöre, dragkedja, ficka …), i andelar av plaggets ruta framifrån. */
export type NwgHinder = Ruta & { vad: string };

/** Det vi vet om ett plagg utöver API:et: skalan, ytorna, hindren och 3D-modellen. Ur lib/nwg/plagg.json. */
export type NwgPlaggData = {
  namn: string;
  /** 3D-modellens fil i public/newwave/models/, eller null. */
  modell: string | null;
  /** Var måtten kommer ifrån: "api", "antaget efter <nr>" eller "saknas". */
  matt: string;
  /** Plaggets längd enligt New Waves måttlinje. */
  langdCm: number | null;
  /** Plaggets ruta i cm (hela plagget med ärmar, framifrån). */
  hojdCm: number | null;
  breddCm: number | null;
  zoner: NwgZon[];
  hinder: NwgHinder[];
  /** Ytor som inte går på plagget, t.ex. "Mitt på bröstet" på ziphoodien. */
  utan: string[];
};

/** Det som behövs för att nå API:et, utan hemligheten. */
export type NwgLage = {
  /** Adress och klient är satta och hemligheten finns. */
  redo: boolean;
  /** Uppladdning påslagen (`NWG_SEND=1`): produkter kan laddas upp, stängas av och slås på. */
  skickar: boolean;
  /** Kontrollen hos New Wave påslagen (`NWG_SEND=dryrun` eller `1`): `?dryRun=true`, där inget sparas. */
  kontrollerar: boolean;
  adress: string;
  butik: string;
  /** Vad som saknas, på svenska, utan värden. */
  problem: string[];
};
