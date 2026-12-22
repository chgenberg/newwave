/**
 * Delarna i ett sammansatt motiv (New Waves krav U2 16.2 och 16.7): flera wordmarks, märken, designer, texter och
 * grafiker på samma yta, var och en i sin ruta med sin färg. Texten kan ha fält som byts per klubb, så att mallen går
 * att köra för alla klubbar. Ren fil utan server: verktyget, kontrollen och ritningen (./motiv.ts) delar den.
 *
 * En yta utan delar är som förut: klubbens wordmark eller märke fyller ytan.
 */

export const DEL_SLAG = ["wordmark", "marke", "design", "text", "grafik"] as const;
export type DelSlag = (typeof DEL_SLAG)[number];
export const SLAG_NAMN: Record<DelSlag, string> = { wordmark: "Wordmark", marke: "Märket", design: "Design", text: "Text", grafik: "Grafik" };

/** Delens färg. Klubbens färger byts mot en annan av klubbens när de inte syns mot plagget; de fasta gör det aldrig. */
export type DelFarg = "klubb1" | "klubb2" | "klubb3" | "vit" | "svart" | `#${string}`;
export const FAST_FARG = { vit: "#FFFFFF", svart: "#111111" } as const;
export const isDelFarg = (v: unknown): v is DelFarg => typeof v === "string" && /^(klubb[123]|vit|svart|#[0-9A-F]{6})$/.test(v);

export type MotivDel = {
  id: string;
  slag: DelSlag;
  /** Delens ruta i andelar av ytan: övre vänstra hörnet, bredden och höjden. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Vridning i grader kring rutans mitt. */
  rot?: number;
  /** Saknas: som motivet är gjort – klubbens färger för wordmark, design och text, filens egna för grafik. */
  farg?: DelFarg;
  /** Wordmark: ett bestämt i stället för körningens, och ändringen av dess delar (lib/delar). */
  mall?: string;
  andring?: { stor?: Record<string, { skala?: number; x?: number; y?: number; farg?: "primary" | "secondary" | "ink" | "paper"; text?: string; dold?: boolean }> };
  /** Design: den uppladdade designen (designs.id). */
  design?: string;
  /** Design: utan klubbens märke ovanför motivet. */
  utanMarke?: boolean;
  /** Grafik: filen (image_graphics.id). */
  grafik?: string;
  /** Text: raderna, med fält som {klubb}. */
  text?: string;
  /** Text: ett av våra typsnitt, en uppladdad fil (`fil:…`), eller klubbens eget (`klubb`). */
  typsnitt?: string;
  versal?: boolean;
  /** Spärr i em. */
  sparr?: number;
  /** Radavstånd i em. */
  rad?: number;
  /** Radbrytning: långa rader bryts där texten blir störst. */
  bryt?: boolean;
  just?: "vanster" | "mitt" | "hoger";
  /** Böjning i grader för en rad på tio tecken; plus är en båge uppåt. */
  bage?: number;
  /** Textens höjd som mest, i andelar av ytans höjd. Saknas: texten fyller rutan. */
  storlek?: number;
};

// ── Fälten ──────────────────────────────────────────────────────────────────

export const FALT = { klubb: "Klubb", ort: "Ort", "år": "År", smeknamn: "Smeknamn", sport: "Sport", kortnamn: "Förkortning" } as const;
export type Falt = keyof typeof FALT;
export type Faltvarden = Partial<Record<Falt, string>>;
const FALTET = /\{([a-zåäö]+)\}/gi;

/** Fälten som texten använder, i ordning. Okända namn inom klammer är vanlig text. */
export const faltI = (text: string): Falt[] => [...new Set([...text.matchAll(FALTET)].map((m) => m[1].toLowerCase()).filter((f): f is Falt => f in FALT))];

/**
 * Texten med klubbens uppgifter. En rad vars fält saknas för klubben utgår (hellre än "Sedan ."), men en rad av bara
 * fält behåller dem som finns ("{ort} {år}" blir orten). Det som saknas kommer tillbaka i `saknas`, så att klubben
 * hamnar bland undantagen.
 */
export function fyllFalt(text: string, v: Faltvarden): { rader: string[]; saknas: Falt[] } {
  const saknas = new Set<Falt>();
  const rader = text.split(/\r?\n/).flatMap((rad) => {
    let hel = true;
    const ut = rad.replace(FALTET, (allt, namn: string) => {
      const f = namn.toLowerCase() as Falt;
      if (!(f in FALT)) return allt;
      const varde = v[f]?.trim();
      if (!varde) {
        saknas.add(f);
        hel = false;
      }
      return varde ?? "";
    });
    if (!hel && /[\p{L}\p{N}]/u.test(rad.replace(FALTET, ""))) return [];
    // Skiljetecken som blivit ensamma i kanten följer inte med.
    const kvar = (hel ? ut : ut.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).replace(/\s+/g, " ").trim();
    return kvar ? [kvar] : [];
  });
  return { rader, saknas: [...saknas] };
}

/** Alla sätt att dela raden i `n` rader vid mellanslagen där den längsta blir så kort som möjligt. */
export function bryt(rad: string, n: number): string[] {
  const ord = rad.split(" ");
  if (n <= 1 || ord.length <= 1) return [rad];
  const k = Math.min(n, ord.length);
  const langd = (a: number, b: number) => ord.slice(a, b).join(" ").length;
  // bast[r][i]: den kortaste längsta raden när orden från i delas i r rader.
  const minne = new Map<string, { v: number; till: number }>();
  const bast = (r: number, i: number): { v: number; till: number } => {
    if (r === 1) return { v: langd(i, ord.length), till: ord.length };
    const nyckel = `${r}:${i}`;
    const hit = minne.get(nyckel);
    if (hit) return hit;
    let b = { v: Infinity, till: i + 1 };
    for (let j = i + 1; j <= ord.length - r + 1; j++) {
      const v = Math.max(langd(i, j), bast(r - 1, j).v);
      if (v < b.v) b = { v, till: j };
    }
    minne.set(nyckel, b);
    return b;
  };
  const ut: string[] = [];
  let i = 0;
  for (let r = k; r >= 1; r--) {
    const till = r === 1 ? ord.length : bast(r, i).till;
    ut.push(ord.slice(i, till).join(" "));
    i = till;
  }
  return ut;
}

// ── Verktyget ───────────────────────────────────────────────────────────────

const mellan = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
export const MINST = 0.04;

/** Rutan inom ytan: minst fyra procent stor, och aldrig utanför kanten. */
export function inomYtan<T extends Pick<MotivDel, "x" | "y" | "w" | "h">>(d: T): T {
  const w = r4(mellan(d.w, MINST, 1));
  const h = r4(mellan(d.h, MINST, 1));
  return { ...d, w, h, x: r4(mellan(d.x, 0, 1 - w)), y: r4(mellan(d.y, 0, 1 - h)) };
}

/** Rutan större eller mindre kring sin mitt, med samma form, så stor som ytan rymmer. */
export function skalad<T extends Pick<MotivDel, "x" | "y" | "w" | "h">>(d: T, faktor: number): T {
  const k = mellan(faktor, MINST / Math.min(d.w, d.h), 1 / Math.max(d.w, d.h));
  const [w, h] = [d.w * k, d.h * k];
  return inomYtan({ ...d, w, h, x: d.x + (d.w - w) / 2, y: d.y + (d.h - h) / 2 });
}

const nyttId = (finns: readonly { id: string }[]) => {
  let n = finns.length + 1;
  while (finns.some((d) => d.id === `del-${n}`)) n++;
  return `del-${n}`;
};

export const MAX_DELAR = 12;

/** En ny del av slaget, under dem som finns när det är plats. */
export function nyDel(slag: DelSlag, finns: readonly MotivDel[], mer: Partial<MotivDel> = {}): MotivDel {
  const bas = { id: nyttId(finns), slag };
  if (!finns.length) return { ...bas, x: 0, y: 0, w: 1, h: 1, ...(slag === "text" ? { text: "{klubb}", typsnitt: "anton", versal: true } : {}), ...mer };
  const under = Math.max(...finns.map((d) => d.y + d.h));
  const h = under <= 0.78 ? Math.min(0.3, 1 - under) : 0.22;
  const y = under <= 0.78 ? under : 1 - h;
  return { ...bas, ...inomYtan({ x: 0.1, y, w: 0.8, h }), ...(slag === "text" ? { text: finns.some((d) => d.slag === "text") ? "{ort}" : "{klubb}", typsnitt: "anton", versal: true } : {}), ...mer };
}

/**
 * Färdiga uppställningar av delarna, att börja med: ett val i stället för sex. Bara fält som nästan alla klubbar har:
 * grundåret är känt för en av nio, och resten hade blivit undantag.
 */
export const UPPSTALLNINGAR = {
  "wordmark-text": {
    namn: "Wordmark och text",
    delar: [
      { id: "del-1", slag: "wordmark", x: 0, y: 0, w: 1, h: 0.76 },
      { id: "del-2", slag: "text", x: 0.1, y: 0.82, w: 0.8, h: 0.13, text: "{ort}", typsnitt: "oswald-bold", versal: true, sparr: 0.12 },
    ],
  },
  "marke-text": {
    namn: "Märke och text",
    delar: [
      { id: "del-1", slag: "marke", x: 0.2, y: 0, w: 0.6, h: 0.62 },
      { id: "del-2", slag: "text", x: 0, y: 0.68, w: 1, h: 0.18, text: "{klubb}", typsnitt: "anton", versal: true },
      { id: "del-3", slag: "text", x: 0.2, y: 0.9, w: 0.6, h: 0.09, text: "{ort}", typsnitt: "oswald-bold", versal: true, sparr: 0.12 },
    ],
  },
  textblock: {
    namn: "Textblock",
    delar: [
      { id: "del-1", slag: "text", x: 0.15, y: 0, w: 0.7, h: 0.1, text: "{sport}", typsnitt: "oswald-bold", versal: true, sparr: 0.2 },
      { id: "del-2", slag: "text", x: 0, y: 0.14, w: 1, h: 0.62, text: "{klubb}", typsnitt: "anton", versal: true, bryt: true, rad: 0.95 },
      { id: "del-3", slag: "text", x: 0.15, y: 0.83, w: 0.7, h: 0.12, text: "{ort}", typsnitt: "oswald-bold", versal: true, sparr: 0.12, farg: "klubb2" },
    ],
  },
} as const satisfies Record<string, { namn: string; delar: MotivDel[] }>;
export type Uppstallning = keyof typeof UPPSTALLNINGAR;
