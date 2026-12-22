import type { Kategori as Oversiktsgrupp } from "@/lib/oversikt/kategori";

/**
 * Egna produkter: kategorierna, teknikerna och reglerna. Filen har inget beroende av databasen eller servern, så att
 * både sidorna och servern läser samma namn och standardvärden.
 */

// ── Teknikerna ──────────────────────────────────────────────────────────────

export const TEKNIKER = ["dtf", "broderi", "vavt", "gravyr", "tampong", "stickat"] as const;
export type Teknik = (typeof TEKNIKER)[number];
export const isTeknik = (v: unknown): v is Teknik => TEKNIKER.includes(v as Teknik);

export const TEKNIK_NAMN: Record<Teknik, string> = { dtf: "Transfer (DTF)", broderi: "Broderi", vavt: "Vävt emblem", gravyr: "Gravyr", tampong: "Tampongtryck", stickat: "Stickat" };

/** Reglerna för en tekniks motiv. `maxFarger` 0 = obegränsat antal färger (fyrfärg). */
export type Regel = { minLinjeMm: number; minTextMm: number; maxFarger: number; enfargat: boolean; maxBreddMm: number; maxHojdMm: number };

/**
 * Våra förslag på regler. De är allmänt rimliga värden för teknikerna och kommer inte från New Wave; de gäller tills en
 * administratör ändrar eller bekräftar dem på sidan Produkter.
 */
export const REGELFORSLAG: Record<Teknik, Regel> = {
  dtf: { minLinjeMm: 0.5, minTextMm: 3, maxFarger: 0, enfargat: false, maxBreddMm: 380, maxHojdMm: 450 },
  broderi: { minLinjeMm: 1, minTextMm: 5, maxFarger: 8, enfargat: false, maxBreddMm: 300, maxHojdMm: 300 },
  vavt: { minLinjeMm: 0.3, minTextMm: 2, maxFarger: 8, enfargat: false, maxBreddMm: 120, maxHojdMm: 120 },
  gravyr: { minLinjeMm: 0.3, minTextMm: 2, maxFarger: 1, enfargat: true, maxBreddMm: 150, maxHojdMm: 150 },
  tampong: { minLinjeMm: 0.25, minTextMm: 2, maxFarger: 1, enfargat: true, maxBreddMm: 100, maxHojdMm: 60 },
  // Stickat följer stickmotorns egna kontroller (lib/scarfProduction.ts); värdena här visas men styr inte motorn.
  stickat: { minLinjeMm: 4, minTextMm: 35, maxFarger: 4, enfargat: false, maxBreddMm: 240, maxHojdMm: 1500 },
};

const mmTal = (v: number) => v.toLocaleString("sv-SE", { maximumFractionDigits: 2 });
/** Regeln på en rad, för sidan Produkter. */
export const regelText = (r: Regel) => [`Linje minst ${mmTal(r.minLinjeMm)} mm`, `text minst ${mmTal(r.minTextMm)} mm`, r.enfargat ? "en färg" : r.maxFarger ? `högst ${r.maxFarger} färger` : "alla färger", `högst ${mmTal(r.maxBreddMm)} × ${mmTal(r.maxHojdMm)} mm`].join(" · ");

/** Teknikerna vars regler går att ändra här. Stickat kontrolleras av stickmotorn, i maskor. */
export const REGELTEKNIKER = TEKNIKER.filter((t) => t !== "stickat");

// ── Kategorierna ────────────────────────────────────────────────────────────

/** `grupp`: var kategorin ligger i översikten och dashboarden (lib/oversikt/kategori.ts). */
export type Produktkategori = { id: string; namn: string; grupp: Oversiktsgrupp; tekniker: Teknik[]; egen: boolean };

export const INBYGGDA_KATEGORIER: Produktkategori[] = [
  { id: "textil", namn: "Textil", grupp: "textil", tekniker: ["dtf", "broderi", "vavt"], egen: false },
  { id: "keps", namn: "Keps", grupp: "kepsar", tekniker: ["broderi", "vavt", "dtf"], egen: false },
  { id: "mossa", namn: "Mössa", grupp: "mossor", tekniker: ["vavt", "broderi", "dtf"], egen: false },
  { id: "halsduk", namn: "Halsduk från lager", grupp: "halsdukar", tekniker: ["vavt", "broderi", "dtf"], egen: false },
  { id: "stickad-halsduk", namn: "Stickad halsduk", grupp: "halsdukar", tekniker: ["stickat"], egen: false },
  { id: "hardvara", namn: "Hårdvara", grupp: "hardvaror", tekniker: ["gravyr", "tampong", "dtf"], egen: false },
];

/** Kategorin stickas av stickeriet med stickmotorn: produkten har inga foton eller ytor, och varje klubb får sin egen halsduk. */
export const stickas = (k: Pick<Produktkategori, "tekniker"> | undefined) => Boolean(k && k.tekniker.length === 1 && k.tekniker[0] === "stickat");

// ── Produkten ───────────────────────────────────────────────────────────────

export const VYER = ["fram", "bak", "sida"] as const;
export type EgenVy = (typeof VYER)[number];
export const VY_NAMN: Record<EgenVy, string> = { fram: "Framifrån", bak: "Bakifrån", sida: "Från sidan" };

export type Ruta = { x: number; y: number; w: number; h: number };

/** Ett foto: kvadratiskt på vit botten. `ruta` är produktens uppmätta ruta i bilden, i andelar av den. */
export type EgetFoto = { id: string; ruta: Ruta };
export type EgenFarg = { namn: string; hex: string; foton: Partial<Record<EgenVy, EgetFoto>> };

/** Vad som får ligga i ytan: designen, klubbmärket, eller båda (då väljs det i klubbkollektionen). */
export const MOTIV = ["bada", "design", "marke"] as const;
export type Motivval = (typeof MOTIV)[number];
export const MOTIV_NAMN: Record<Motivval, string> = { bada: "Design eller klubbmärke", design: "Bara design", marke: "Bara klubbmärke" };

/** Emblemets form: direkt på produkten, eller en lapp med botten och kant. */
export const FORMER = ["fri", "rektangel", "rund", "kontur"] as const;
export type Form = (typeof FORMER)[number];
export const FORM_NAMN: Record<Form, string> = { fri: "Utan lapp", rektangel: "Rektangel", rund: "Rund", kontur: "Efter motivet" };
/** Formerna tekniken kan ha: ett vävt emblem är alltid en lapp; tryck och gravyr ligger alltid direkt på produkten. */
export const formerFor = (t: Teknik): readonly Form[] => (t === "vavt" ? ["rektangel", "rund", "kontur"] : t === "broderi" ? FORMER : ["fri"]);

/**
 * En yta, ritad på fotot i sin vy: `x`, `y`, `w` och `h` i andelar av produktens ruta i fotot, och det verkliga måttet i
 * mm. `rundad`: ytan ligger på en rund form (en flaska, en keps), så att motivet böjs i bilden.
 */
export type EgenYta = Ruta & { id: string; namn: string; vy: EgenVy; breddMm: number; hojdMm: number; teknik: Teknik; motiv: Motivval; form: Form; rundad?: boolean };

export type EgenProduktData = {
  namn: string;
  kategori: string;
  /** Priset i hela kronor; saknas = priset sätts i shoppen, som för New Waves plagg. */
  prisKr?: number;
  storlekar: string[];
  farger: EgenFarg[];
  ytor: EgenYta[];
};

export type EgenProdukt = { id: string; companyId: string; sku: string; version: number; dold: boolean; data: EgenProduktData; andradAt: string };

// ── Ytorna i klubbkollektionen ──────────────────────────────────────────────

/** Ytans id är `yta-a` … `yta-j`; `yta-a-m` är samma yta med klubbmärket i stället för designen. */
export const YTA_ID = /^yta-[a-j]$/;
export const YTVAL = /^yta-[a-j](?:-m)?$/;
export type Ytval = `yta-${string}`;
const MARKE = "-m";
export const ytansId = (val: string) => (val.endsWith(MARKE) ? val.slice(0, -MARKE.length) : val);
export const arMarkesval = (val: string) => YTVAL.test(val) && val.endsWith(MARKE);

/** Valen som ytorna ger, i ordning: designen och klubbmärket var för sig när ytan tar båda. */
export function ytvalen(ytor: readonly EgenYta[]): { id: Ytval; yta: EgenYta; namn: string }[] {
  return ytor.flatMap((y) => [
    ...(y.motiv !== "marke" ? [{ id: y.id as Ytval, yta: y, namn: y.namn }] : []),
    ...(y.motiv !== "design" ? [{ id: `${y.id}${MARKE}` as Ytval, yta: y, namn: `${y.namn}, klubbmärket` }] : []),
  ]);
}
