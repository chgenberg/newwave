/**
 * Ett upplägg: halsduken beskriven med byggstenar i stället för ett recept – bottnen, ränderna, märkets plats och
 * raderna. Läsagenten fyller i det ur en uppladdad skiss, önskemålet Logopanel är ett färdigt upplägg, och beställaren
 * kan ändra det efteråt. Receptet i scarfRecipes.ts gör det till en design som går att sticka: måtten rättas dit, så
 * att ränder, märke och text alltid håller sig till stickeriets regler.
 *
 * Mått i mm på den färdiga halsduken, 130 × 18 cm. Inget här behöver servern.
 */

/** Längs halsduken, eller tvärs över den (en tvärrand är ett varv runt tuben). */
export type StripeDir = "langs" | "tvars";
/** Längsränder: vid ena långsidan, mitt på eller vid båda långsidorna. Tvärränder: över hela halsduken eller bara i ändarna. */
export type StripePlace = "kant" | "mitt" | "bada" | "hela" | "andar";

export type LayoutStripes = {
  dir: StripeDir;
  place: StripePlace;
  /** Varje rands färg i ordning. Längsränder räknas från den långsida som är till vänster när märkets ände hänger nedåt, tvärränder från änden. */
  colors: string[];
  /** Randens bredd, och bottnen mellan två ränder. */
  mm: number;
  gap: number;
  /** Längsränder vid kanten: avståndet från långsidan till den första randen. */
  first: number;
};

/** Märket i ena änden, i båda ändar eller mitt på halsduken. */
export type MarkAt = "ande" | "andar" | "mitt";

export type LayoutMark = {
  at: MarkAt;
  /** Panelens färg bakom märket. Samma som bottnen betyder ingen synlig panel. */
  panel: string;
  /** Märket står rätt när änden hänger (vridet ett kvarts varv), annars när halsduken ligger. */
  hangs: boolean;
};

export type ScarfLayout = { stripes: LayoutStripes | null; mark: LayoutMark | null };

/** Gränserna som upplägget rättas till – i formulären, hos läsagenten och i receptet. */
export const LAYOUT = {
  /** Flest ränder: tillsammans med botten, panel och märkets färger ska garnerna rymmas i maskinens sju. */
  colors: 6,
  /** Smalaste randen är två maskor. Tvärränder får vara breda, som på en bar scarf. */
  mm: [3, 120] as [number, number],
  gap: [0, 120] as [number, number],
  /** Den första randen håller sig innanför den fria kanten mot vikningen, 10 nålar. */
  first: [15, 80] as [number, number],
  /** Raden vid märket. */
  line: 12,
  /** Texten längs halsduken. */
  text: 24,
};

export const STRIPE_PLACES: Record<StripeDir, StripePlace[]> = { langs: ["kant", "mitt", "bada"], tvars: ["hela", "andar"] };
export const PLACE_LABEL: Record<StripePlace, string> = { kant: "Vid ena kanten", mitt: "Mitt på", bada: "Vid båda kanterna", hela: "Hela halsduken", andar: "I ändarna" };
export const MARK_LABEL: Record<MarkAt, string> = { ande: "I ena änden", andar: "I båda ändar", mitt: "Mitt på" };

const HEX = /^#[0-9A-Fa-f]{6}$/;
const clamp = (v: unknown, [lo, hi]: [number, number], or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : or);
const color = (v: unknown, or: string) => (typeof v === "string" && HEX.test(v) ? v.toUpperCase() : or);

/** Ett upplägg med tillåtna värden: färger som hex, mått inom gränserna och en plats som hör till randens riktning. */
export function tidyLayout(raw: ScarfLayout | null | undefined): ScarfLayout {
  const s = raw?.stripes;
  const colors = (s?.colors ?? []).filter((c) => typeof c === "string" && HEX.test(c)).map((c) => c.toUpperCase()).slice(0, LAYOUT.colors);
  const dir: StripeDir = s?.dir === "tvars" ? "tvars" : "langs";
  const stripes: LayoutStripes | null =
    s && colors.length
      ? { dir, place: STRIPE_PLACES[dir].includes(s.place) ? s.place : STRIPE_PLACES[dir][0], colors, mm: clamp(s.mm, LAYOUT.mm, 9), gap: clamp(s.gap, LAYOUT.gap, 24), first: clamp(s.first, LAYOUT.first, 30) }
      : null;
  const m = raw?.mark;
  const mark: LayoutMark | null = m ? { at: m.at === "andar" || m.at === "mitt" ? m.at : "ande", panel: color(m.panel, "#FFFFFF"), hangs: m.hangs !== false } : null;
  return { stripes, mark };
}

/** Logopanelens mått: ränderna längs halsduken. */
export const PANEL_STRIPES = { first: 30, mm: 9, gap: 24 };

/** Halsdukens namn efter bottnens färg, till exempel "Marinblå botten" – så att namnet följer med när bottnen byts. */
export function groundTitle(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [mx, mn] = [Math.max(r, g, b), Math.min(r, g, b)];
  const l = (mx + mn) / 2;
  const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
  const h = (mx === mn ? 0 : mx === r ? ((g - b) / (mx - mn) + 6) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4) * 60;
  const name =
    l > 0.93 && s < 0.5 ? "Vit"
    : l < 0.1 ? "Svart"
    : s < 0.12 ? (l > 0.6 ? "Ljusgrå" : l < 0.3 ? "Mörkgrå" : "Grå")
    : h < 15 || h >= 345 ? (l < 0.3 ? "Vinröd" : "Röd")
    : h < 45 ? (l < 0.3 ? "Brun" : "Orange")
    : h < 68 ? "Gul"
    : h < 165 ? (l < 0.3 ? "Mörkgrön" : "Grön")
    : h < 190 ? "Turkos"
    : h < 255 ? (l < 0.34 ? "Marinblå" : l > 0.62 || h < 212 ? "Ljusblå" : "Blå")
    : h < 290 ? "Lila"
    : l < 0.3 ? "Vinröd" : "Rosa";
  return `${name} botten`;
}
