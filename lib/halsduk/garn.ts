import { deltaE, hexToRgb } from "@/lib/scarf";
import type { Knitted } from "@/lib/scarfEngine";

/**
 * Stickeriets färgpaket (New Waves krav U1 2): garnerna halsduken får stickas i, hur många som ryms, och nivåerna.
 * Rena regler utan databas – paketen ligger i ./paket.ts. Utan paket stickas halsduken i klubbens egna färger, som förut.
 */

export type Garn = { namn: string; kod: string; hex: string };
/** `perHalsduk` och `perVarv`: högsta antalet garner. Maskinens egna gränser (sju, och fyra per varv i full fart) gäller alltid. */
export type Paket = { id: string; version: number; namn: string; garner: Garn[]; perHalsduk: number; perVarv: number };

/** Det som en nivå kan innehålla. Den klassiska klubbhalsduken med klubbens märke ingår alltid. */
export const INGAR = ["wordmark", "motiv", "personlig"] as const;
export type Ingar = (typeof INGAR)[number];
export const INGAR_NAMN: Record<Ingar, string> = { wordmark: "Wordmark", motiv: "Uppladdat motiv", personlig: "Namn och text" };
export type Niva = { id: string; namn: string; ingar: Ingar[]; /** Färgpaketen som hör till nivån. Tomt = alla. */ paket: string[] };

/** Färgpaketet och nivån som en halsduk stickas med, sparade i specifikationen som de var när den skapades. */
export type GarnVal = { paket?: { id: string; version: number; namn: string }; niva?: { id: string; namn: string; ingar: Ingar[] } };
export const nivanHar = (g: GarnVal | null | undefined, vad: Ingar) => !g?.niva || g.niva.ingar.includes(vad);

/** Hur många garner halsduken får ha. */
export type Granser = { perHalsduk: number; perVarv: number };

/**
 * Över det här avståndet (deltaE, CIE76) syns skillnaden tydligt när färgerna ligger bredvid varandra, och den som
 * väljer ska få veta det. Samma mått som stickmotorn skiljer garner med.
 */
export const LANGT_IFRAN = 10;

export const narmast = (hex: string, garner: readonly Garn[]): Garn => garner.reduce((b, g) => (deltaE(g.hex, hex) < deltaE(b.hex, hex) ? g : b), garner[0]);

const ljus = (hex: string) => {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
/** Skillnad i ljushet, 0–255: samma mått som halsdukens textfärg väljs efter (lib/poc/build.ts). */
export const kontrast = (a: string, b: string) => Math.abs(ljus(a) - ljus(b));
/** Så stor skillnad i ljushet behövs för att text ska synas mot bottnen. */
export const SYNS = 70;

/** Garnet i paketet närmast `hex` som syns mot `botten`; syns inget väljs det som skiljer sig mest. */
export function synligast(hex: string, botten: string, garner: readonly Garn[]): Garn {
  const syns = garner.filter((g) => kontrast(g.hex, botten) >= SYNS);
  return syns.length ? narmast(hex, syns) : garner.reduce((b, g) => (kontrast(g.hex, botten) > kontrast(b.hex, botten) ? g : b), garner[0]);
}

export type Avvikelse = { farg: string; garn: Garn; avstand: number };

/** Färgerna som ligger långt från sitt närmaste garn i paketet. Klubbens färg och märkets nästan likadana räknas som en. */
export function avvikelser(farger: readonly string[], garner: readonly Garn[]): Avvikelse[] {
  const ut: Avvikelse[] = [];
  for (const farg of new Set(farger.map((f) => f.toUpperCase()))) {
    const garn = narmast(farg, garner);
    const avstand = Math.round(deltaE(garn.hex, farg) * 10) / 10;
    if (avstand > LANGT_IFRAN && !ut.some((a) => a.garn.hex === garn.hex && deltaE(a.farg, farg) < 6)) ut.push({ farg, garn, avstand });
  }
  return ut;
}

/** Klubbens färger som paketets garner, utan dubbletter, i samma ordning. */
export const somGarner = (farger: readonly string[], garner: readonly Garn[]): string[] => [...new Set(farger.map((f) => narmast(f, garner).hex.toUpperCase()))];

/**
 * Den stickade halsduken med bara paketets garner: en färg som ändå inte finns i paketet (ett märkes mellanton, svart
 * eller vitt som motorn lagt till) får det närmaste garnet, och två färger med samma garn blir ett.
 */
export function iPaketet(knit: Knitted, garner: readonly Garn[]): Knitted {
  const till = knit.palette.map((h) => narmast(h, garner).hex.toUpperCase());
  if (till.every((h, i) => h === knit.palette[i].toUpperCase())) return knit;
  const palette = [...new Set(till)];
  const plats = till.map((h) => palette.indexOf(h));
  const byt = (c: Uint8Array) => c.map((v) => plats[v]);
  const frans = ([a, b]: [number, number]): [number, number] => [plats[a], plats[b]];
  const sida = (f: Knitted["faces"][number]) => ({ ...f, cells: byt(f.cells), ...(f.fringe ? { fringe: frans(f.fringe) } : {}) });
  return { ...knit, palette, cells: byt(knit.cells), faces: [sida(knit.faces[0]), sida(knit.faces[1])], fringe: frans(knit.fringe) };
}

/** Bär halsduken något garn som inte finns i paketet? En sparad halsduk behåller garnerna den gjordes med. */
export const utanforPaketet = (farger: readonly string[], garner: readonly { hex: string }[]) => farger.some((h) => !garner.some((g) => g.hex.toUpperCase() === h.toUpperCase()));

/** Garnerna i den stickade halsduken, i ordning, med namn och kod ur paketet. */
export const garnlistan = (palette: readonly string[], garner: readonly Garn[]) => palette.map((h) => garner.find((g) => g.hex.toUpperCase() === h.toUpperCase()) ?? narmast(h, garner));

// ── Adressen ────────────────────────────────────────────────────────────────

const BOKSTAV: Record<Ingar, string> = { wordmark: "w", motiv: "m", personlig: "p" };

/** Valet i förhandsbildens adress. Utan val är adressen som förut. */
export const garnParam = (g?: GarnVal | null) => `${g?.paket ? `&g=${encodeURIComponent(`${g.paket.id}.${g.paket.version}`)}` : ""}${g?.niva ? `&n=${INGAR.filter((i) => g.niva!.ingar.includes(i)).map((i) => BOKSTAV[i]).join("") || "0"}` : ""}`;

/** Läser valet ur adressen: bara det som avgör hur halsduken blir (namnen står i produkten). */
export function garnUrAdress(q: URLSearchParams): GarnVal | undefined {
  const p = /^(gp-[a-z0-9]{6,40})\.(\d{1,6})$/.exec(q.get("g") ?? "");
  const n = /^[wmp0]{1,3}$/.exec(q.get("n") ?? "")?.[0];
  if (!p && !n) return undefined;
  return { ...(p ? { paket: { id: p[1], version: Number(p[2]), namn: "" } } : {}), ...(n ? { niva: { id: "", namn: "", ingar: INGAR.filter((i) => n.includes(BOKSTAV[i])) } } : {}) };
}
