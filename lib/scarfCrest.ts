import sharp from "sharp";
import type { Rgb } from "./scarf";

/**
 * Ett märke i maskor.
 *
 * Märket läses in åtta gånger tätare än maskorna i varje led och varje maska får den färg som täcker mest av den. Då
 * förlorar en linje, en bokstavsdel eller en lucka som är smalare än en maska överallt: den blir spridda prickar eller
 * försvinner (AIK-solens strålar, nian i 1891 som blev en nolla). Därför får varje sådan detalj minst en maska, och dess
 * maskor hänger ihop sida mot sida längs de maskor den täcker mest – som när ett typsnitt ritas på en skärm i liten
 * storlek. Små detaljer går före stora ytor, så att hål och luckor (insidan av en åtta) finns kvar när linjerna runt dem
 * dras ihop. Kantutjämningen i bilden (en smal skarv mellan två färger som hamnat närmast en tredje) räknas inte.
 *
 * Rak text i märket som blir lägre än tio maskor (årtalet i AIK:s märke) ritas om maska för maska med ett eget typsnitt
 * på sju maskor, på samma plats och i samma färg – var texten står vet märkesläsaren (lib/scarfCrestReview.ts).
 */

/** Provpunkter per maska i varje led. */
const K = 8;
/** Detaljer mindre än så här (andel av en maska) är brus från bildens kanter och räknas inte. */
const MIN_AREA = 0.3;
/** En detalj som inte vann någon maska får den den täcker mest – om den täcker minst så här mycket av den. */
const MIN_COVER = 0.2;
/** Maskor en detalj får dras genom för att hänga ihop. */
const PATH_COVER = 0.08;
/** Detaljer upp till så här många maskor stora behåller sina maskor när större detaljer dras ihop. */
const SMALL = 14;
/** En detalj som i snitt täcker mindre än så här av maskorna den berör är en linje: den dras ihop och behåller sina maskor. */
const THIN = 0.6;
/**
 * En kontur mellan två olika färger (Växjö-lejonets guldkant mellan orange och vitt) smalare än så här (andel av en
 * maska) får ingen egen maska: den skulle bli flera gånger så bred och prickig, och gränsen mellan färgerna syns ändå.
 * En linje på en och samma botten (solens strålar) försvinner helt utan sin maska och får den alltid.
 */
const OUTLINE_WIDTH = 0.5;
/** Så stor del av kanten som ska gränsa mot samma färg för att detaljen ska ligga på en botten. */
const ONE_GROUND = 0.85;
/** Text lägre än så här många maskor ritas om med typsnittet. */
export const CREST_TEXT_MIN = 10;
/**
 * Små detaljer (högst så här många maskor) med minst tre andra av samma färg närmare än `CLUSTER_GAP` maskor är en
 * struktur – hålen i ett padelracket. Solens strålar har bara grannen på var sida.
 */
const CLUSTER_AREA = 2;
const CLUSTER_GAP = 2.6;
/** Långa tunna detaljer större än så här (maskor) dras inte ihop – ett racket med strängar är en sådan. */
const LINE_AREA = 40;
/** När märket förenklas tas små detaljer smalare än så här (andel av en maska) bort helt. */
const SIMPLE_WIDTH = 0.6;

/** Text i märket: som den står, om den står rakt (vågrätt och rättvänd), och var – andelar av bildens bredd och höjd. */
export type CrestText = { text: string; straight: boolean; box: [number, number, number, number] };
export type CrestTextResult = { text: string; cells: number; redrawn: boolean; why?: string };

export type CrestStitches = {
  /** `x * ny + y` (x längs bildens bredd, y nedåt), garnets index i paletten, -1 där märket är genomskinligt. */
  cells: Int16Array;
  /** Maskor som är avsiktliga och inte ska städas bort: tunna detaljer som fått en maska, och omritad text. */
  kept: Uint8Array;
  nx: number;
  ny: number;
  texts: CrestTextResult[];
};

// --- Typsnittet ----------------------------------------------------------------

/** Sju maskor högt. Bredden är tecknets egen; en maska luft mellan tecknen. */
const GLYPHS: Record<string, string[]> = {
  "0": [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  "1": [".#.", "##.", ".#.", ".#.", ".#.", ".#.", "###"],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["###..", "#..#.", "#...#", "#...#", "#...#", "#..#.", "###.."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  Å: ["..#..", ".....", ".###.", "#...#", "#####", "#...#", "#...#"],
  Ä: [".#.#.", ".....", ".###.", "#...#", "#####", "#...#", "#...#"],
  Ö: [".#.#.", ".....", ".###.", "#...#", "#...#", "#...#", ".###."],
  Ü: [".#.#.", ".....", "#...#", "#...#", "#...#", "#...#", ".###."],
  ".": [".", ".", ".", ".", ".", ".", "#"],
  "·": [".", ".", ".", "#", ".", ".", "."],
  "•": [".", ".", ".", "#", ".", ".", "."],
  "-": ["...", "...", "...", "###", "...", "...", "..."],
  "–": ["...", "...", "...", "###", "...", "...", "..."],
  "'": ["#", "#", ".", ".", ".", ".", "."],
  "/": ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
  " ": ["..", "..", "..", "..", "..", "..", ".."],
};
const GLYPH_H = 7;

/** Texten satt i typsnittet: de tända maskorna (kolumn, rad) och bredden, eller null om ett tecken saknas. */
function setText(text: string) {
  const dots: [number, number][] = [];
  let x = 0;
  for (const ch of [...text.toUpperCase()]) {
    const g = GLYPHS[ch];
    if (!g) return null;
    g.forEach((row, y) => [...row].forEach((c, gx) => c === "#" && dots.push([x + gx, y])));
    x += g[0].length + 1;
  }
  return { dots, width: Math.max(0, x - 1) };
}

// --- Hjälpare ------------------------------------------------------------------

/** Minsta först; lika avstånd i maskans ordning, så att resultatet alltid blir detsamma. */
class Heap {
  private a: [number, number][] = [];
  get size() {
    return this.a.length;
  }
  private less(i: number, j: number) {
    const [x, y] = [this.a[i], this.a[j]];
    return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
  }
  push(d: number, g: number) {
    const a = this.a;
    a.push([d, g]);
    for (let i = a.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop(): [number, number] {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        const [l, r] = [i * 2 + 1, i * 2 + 2];
        let m = i;
        if (l < a.length && this.less(l, m)) m = l;
        if (r < a.length && this.less(r, m)) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

function nearestOf(rgb: Rgb[], allowed: number[]) {
  const cache = new Map<number, number>();
  return (r: number, g: number, b: number) => {
    const key = (r << 16) | (g << 8) | b;
    let v = cache.get(key);
    if (v === undefined) {
      let bestD = Infinity;
      v = 0;
      allowed.forEach((i, k) => {
        const p = rgb[i];
        const d = (p[0] - r) ** 2 * 0.3 + (p[1] - g) ** 2 * 0.59 + (p[2] - b) ** 2 * 0.11;
        if (d < bestD) [v, bestD] = [k, d];
      });
      cache.set(key, v);
    }
    return v;
  };
}

// --- Märket i maskor -------------------------------------------------------------

/**
 * Märket som `nx` × `ny` maskor (bildens bredd × höjd) i garnerna `allowed`. Bilden ska vara beskuren till märket;
 * genomskinligt blir -1, så att bottnen eller plattan syns där. `simplify` tar också bort smala detaljer som är smalare
 * än en maska (1: de oregelbundna, 2: alla smala streck) – det märkesgranskaren väljer när de annars blir spridda prickar.
 */
export async function crestStitches(image: Buffer, nx: number, ny: number, rgb: Rgb[], allowed: number[], opts: { texts?: CrestText[]; simplify?: 0 | 1 | 2 } = {}): Promise<CrestStitches> {
  const [w, h] = [nx * K, ny * K];
  const { data } = await sharp(image).ensureAlpha().resize(w, h, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer({ resolveWithObject: true });
  const T = allowed.length;
  const L = T + 1;
  const near = nearestOf(rgb, allowed);
  let lab = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) lab[p] = data[i + 3] < 128 ? T : near(data[i], data[i + 1], data[i + 2]);

  // Kantutjämning: ett bildelement mellan två färger kan ligga närmast en tredje (mitt emellan orange och vitt ligger
  // närmast guld). Förklaras det bättre som en blandning av två färger som finns intill, får det den närmaste av dem.
  const fixed = new Uint8Array(lab);
  const wt = [0.3, 0.59, 0.11];
  const dist2 = (c: number[], q: Rgb) => wt[0] * (c[0] - q[0]) ** 2 + wt[1] * (c[1] - q[1]) ** 2 + wt[2] * (c[2] - q[2]) ** 2;
  const present = new Set<number>();
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const p = y * w + x;
      const l = lab[p];
      if (l === T) continue;
      const c = [data[p * 4], data[p * 4 + 1], data[p * 4 + 2]];
      const own = dist2(c, rgb[allowed[l]]);
      if (own < 15 * 15) continue;
      present.clear();
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const v = lab[p + dy * w + dx];
        if (v !== l && v !== T) present.add(v);
      }
      if (present.size < 2) continue;
      const others = [...present];
      let best = -1;
      let bestD = own * 0.25;
      for (let i = 0; i < others.length; i++)
        for (let j = i + 1; j < others.length; j++) {
          const [a, b] = [rgb[allowed[others[i]]], rgb[allowed[others[j]]]];
          const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
          const len = wt[0] * ab[0] ** 2 + wt[1] * ab[1] ** 2 + wt[2] * ab[2] ** 2;
          if (!len) continue;
          const t = (wt[0] * (c[0] - a[0]) * ab[0] + wt[1] * (c[1] - a[1]) * ab[1] + wt[2] * (c[2] - a[2]) * ab[2]) / len;
          if (t <= 0 || t >= 1) continue;
          const d = dist2(c, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]);
          if (d < bestD) [best, bestD] = [t < 0.5 ? others[i] : others[j], d];
        }
      if (best >= 0) fixed[p] = best;
    }
  }
  lab = fixed;

  // Ett bildelement brett skarv mellan två färger tas bort.
  const counts = new Uint8Array(L);
  const smooth = new Uint8Array(lab);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      counts.fill(0);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) counts[lab[(y + dy) * w + x + dx]]++;
      const v = lab[y * w + x];
      if (counts[v] > 3) continue;
      let best = v;
      for (let l = 0; l < L; l++) if (counts[l] > counts[best]) best = l;
      if (counts[best] >= 5) smooth[y * w + x] = best;
    }
  }
  lab = smooth;

  // Täckning per maska och färg, och den färg som täcker mest.
  const stitch = (x: number, y: number) => Math.floor(x / K) * ny + Math.floor(y / K);
  const N = nx * ny;
  const cov = new Uint16Array(N * L);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cov[stitch(x, y) * L + lab[y * w + x]]++;
  const out = new Int16Array(N);
  for (let g = 0; g < N; g++) {
    let best = 0;
    for (let l = 1; l < L; l++) if (cov[g * L + l] > cov[g * L + best]) best = l;
    out[g] = best;
  }

  // Detaljerna: sammanhängande ytor (sida mot sida) av samma färg i den täta bilden, med hur mycket de täcker av varje
  // maska, och hur mycket som är kvar när ytan krymps ett bildelement (en skarv på ett eller två bildelement har ingen kärna).
  const comp = new Int32Array(w * h).fill(-1);
  type Detail = { label: number; area: number; core: number; edge: number; around: number[]; foot: Map<number, number>; box: [number, number, number, number]; m: [number, number, number, number, number] };
  const details: Detail[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (comp[start] >= 0) continue;
    const id = details.length;
    const label = lab[start];
    const foot = new Map<number, number>();
    let [area, core, edge, x0, y0, x1, y1] = [0, 0, 0, w, h, -1, -1];
    const around = new Array<number>(L).fill(0);
    // Läge och utbredning i maskor (summor av x, y, x², y², xy), för att se om detaljen är ett rakt streck.
    const m: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    comp[start] = id;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const [x, y] = [p % w, (p / w) | 0];
      area++;
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      const g = stitch(x, y);
      foot.set(g, (foot.get(g) ?? 0) + 1);
      const [u, v] = [(x + 0.5) / K, (y + 0.5) / K];
      m[0] += u;
      m[1] += v;
      m[2] += u * u;
      m[3] += v * v;
      m[4] += u * v;
      let inner = 0;
      for (const [q, ok] of [
        [p - 1, x > 0],
        [p + 1, x < w - 1],
        [p - w, y > 0],
        [p + w, y < h - 1],
      ] as [number, boolean][]) {
        if (!ok) {
          around[T]++;
          continue;
        }
        if (lab[q] !== label) {
          around[lab[q]]++;
          continue;
        }
        inner++;
        if (comp[q] < 0) {
          comp[q] = id;
          stack.push(q);
        }
      }
      if (inner === 4) core++;
      edge += 4 - inner;
    }
    details.push({ label, area, core, edge, around, foot, box: [x0, y0, x1, y1], m });
  }

  const full = K * K;
  const kept = new Uint8Array(N);
  const locked = new Int16Array(N).fill(-1);
  const take = (g: number, label: number) => {
    if (out[g] !== label) kept[g] = 1;
    out[g] = label;
    locked[g] = label;
  };
  /** Grannarna sida mot sida, och med `corners` även hörn mot hörn. */
  const neighbours = (g: number, corners = false) => {
    const [x, y] = [(g / ny) | 0, g % ny];
    const n: number[] = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        if ((!dx && !dy) || (!corners && dx && dy)) continue;
        const [xx, yy] = [x + dx, y + dy];
        if (xx >= 0 && yy >= 0 && xx < nx && yy < ny) n.push(xx * ny + yy);
      }
    return n;
  };
  /** Bitarna av maskorna i `won`. En linje snett över maskorna hänger ihop hörn mot hörn, som i stickeriets egna mönster. */
  const pieces = (won: Set<number>) => {
    const seen = new Set<number>();
    const parts: number[][] = [];
    for (const g of won) {
      if (seen.has(g)) continue;
      const piece = [g];
      seen.add(g);
      for (let i = 0; i < piece.length; i++)
        for (const q of neighbours(piece[i], true))
          if (won.has(q) && !seen.has(q)) {
            seen.add(q);
            piece.push(q);
          }
      parts.push(piece);
    }
    return parts;
  };

  // Bredden på en detalj: ytan delad med halva omkretsen. En hårfin kontur (Växjö-lejonets guldkant, en fjärdedels maska)
  // kan inte stickas – den skulle bli fyra gånger så bred och prickig – och får ingen egen maska.
  const width = (d: Detail) => (2 * d.area) / Math.max(1, d.edge) / K;
  const oneGround = (d: Detail) => Math.max(...d.around) >= ONE_GROUND * d.edge;
  /** Detaljen som ett streck: mitt, riktning, längd och bredd i maskor (ur spridningen kring mitten). */
  const shape = (d: Detail) => {
    const [mx, my] = [d.m[0] / d.area, d.m[1] / d.area];
    const [cxx, cyy, cxy] = [d.m[2] / d.area - mx * mx, d.m[3] / d.area - my * my, d.m[4] / d.area - mx * my];
    const tr = (cxx + cyy) / 2;
    const det = Math.sqrt(Math.max(0, ((cxx - cyy) / 2) ** 2 + cxy * cxy));
    const [l1, l2] = [tr + det, Math.max(0, tr - det)];
    const angle = Math.atan2(l1 - cxx, cxy || 1e-9);
    const dir = Math.abs(cxy) < 1e-9 ? (cxx >= cyy ? [1, 0] : [0, 1]) : [Math.cos(angle), Math.sin(angle)];
    return { mx, my, dir, len: Math.sqrt(12 * l1), wid: Math.sqrt(12 * l2) };
  };
  /** Ett rakt, smalt streck på en botten – solens strålar, murstenarna i AIK:s krona. */
  const straight = (d: Detail) => {
    const s = shape(d);
    return s.len >= 1.5 && s.wid < 0.9 && s.len >= 3 * Math.max(s.wid, 0.1);
  };
  /** Detaljens maskor får den färg som täcker mest av resten av maskan. */
  const drop = (d: Detail) => {
    for (const [g, n] of d.foot) {
      if (out[g] !== d.label || n * 2 < cov[g * L + d.label]) continue;
      let best = -1;
      for (let l = 0; l < L; l++) if (l !== d.label && (best < 0 || cov[g * L + l] > cov[g * L + best])) best = l;
      out[g] = best;
    }
  };
  // En hårfin kontur mellan två färger stickas inte alls: annars blir den lösa maskor där den råkar vinna en maska.
  // Förenklat tas också smala, oregelbundna bitar på en botten bort, men inte prickar, raka streck eller långa linjer.
  // Rak text som märkesläsaren hittat förenklas aldrig bort (FIS-raden i World Cup-loggan), även när den är för liten
  // för att ritas om.
  const inText = (d: Detail) => {
    const [cx, cy] = [(d.box[0] + d.box[2]) / 2 / w, (d.box[1] + d.box[3]) / 2 / h];
    return (opts.texts ?? []).some((t) => t.straight && cx >= t.box[0] - 0.02 && cx <= t.box[2] + 0.02 && cy >= t.box[1] - 0.02 && cy <= t.box[3] + 0.02);
  };
  const dropped = new Set<number>();
  details.forEach((d, i) => {
    if (d.label === T) return;
    const outline = !oneGround(d) && width(d) < OUTLINE_WIDTH;
    // En smal stump kortare än en och en halv maska (strålens spets, de små strecken under AIK:s krona) blir bara en prick.
    const stub = oneGround(d) && width(d) < OUTLINE_WIDTH && shape(d).len < 1.5 && shape(d).len >= 1.6 * Math.max(shape(d).wid, 0.1);
    // Förenklat (1) tas de smala, oregelbundna bitarna bort – raka streck ritas redan rena. Mest förenklat (2) tas alla
    // smala streck bort: solens strålar och murstenarna i AIK:s krona finns då inte kvar, men inget blir prickar.
    const thinLine = Boolean(opts.simplify) && oneGround(d) && d.area <= SMALL * full && width(d) < SIMPLE_WIDTH && (opts.simplify === 2 || !straight(d)) && shape(d).len >= 2.5 * Math.max(shape(d).wid, 0.2);
    if ((!outline && !thinLine && !stub) || ((thinLine || stub) && inText(d))) return;
    dropped.add(i);
    drop(d);
  });
  // Många små detaljer tätt intill varandra är en struktur (hålen i ett racket, ett nät): en maska åt var och en blir ett
  // prickmönster. Där avgör den färg som täcker mest, som förut.
  const tiny = details.map((d, i) => ({ d, i, s: shape(d) })).filter(({ d }) => d.label !== T && d.area >= MIN_AREA * full && d.area <= CLUSTER_AREA * full);
  const crowded = new Set<number>();
  const close = (a: (typeof tiny)[number], b: (typeof tiny)[number]) => b.i !== a.i && b.d.label === a.d.label && Math.hypot(a.s.mx - b.s.mx, a.s.my - b.s.my) < CLUSTER_GAP;
  const dense = tiny.filter((a) => tiny.filter((b) => close(a, b)).length >= 3);
  for (const a of dense) crowded.add(a.i);
  const order = details
    .map((d, i) => ({ ...d, i, line: oneGround(d) }))
    .filter((d) => !dropped.has(d.i) && !crowded.has(d.i) && d.area >= MIN_AREA * full && d.core >= 0.1 * full && (d.line || width(d) >= OUTLINE_WIDTH))
    .sort((a, b) => a.area - b.area || a.i - b.i);
  for (const d of order) {
    // Ett rakt, smalt streck ritas som ett rakt streck av maskor, lika långt som i märket, i stället för att bli streckat.
    if (d.line && d.area <= SMALL * full && width(d) < SIMPLE_WIDTH && straight(d)) {
      const { mx, my, dir, len } = shape(d);
      const half = Math.max(0, len / 2 - 0.5);
      const steps = Math.max(1, Math.round(Math.max(Math.abs(dir[0]), Math.abs(dir[1])) * half * 2));
      // Sida mot sida hela vägen: ett snett streck blir en trappa, inte maskor som bara möts i hörnen (de ser ut som prickar).
      const line: number[] = [];
      const add = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= nx || y >= ny) return;
        const g = x * ny + y;
        if (!line.includes(g)) line.push(g);
      };
      let last: [number, number] | null = null;
      for (let k = 0; k <= steps; k++) {
        const t = -half + (2 * half * k) / steps;
        const [x, y] = [Math.floor(mx + dir[0] * t), Math.floor(my + dir[1] * t)];
        if (last && x !== last[0] && y !== last[1]) {
          const [a, b] = [last[0] * ny + y, x * ny + last[1]];
          const pick = (d.foot.get(a) ?? 0) >= (d.foot.get(b) ?? 0) ? [last[0], y] : [x, last[1]];
          add(pick[0], pick[1]);
        }
        add(x, y);
        last = [x, y];
      }
      if (line.length && line.every((g) => locked[g] < 0 || locked[g] === d.label)) {
        // Bara strecket: maskor bredvid som streckets kant råkade vinna tas bort, så att det inte får hakar.
        drop(d);
        for (const g of line) take(g, d.label);
        continue;
      }
    }
    // Stora ytor (bottnen i märket) behöver inget: de har redan sina maskor och får inte skära igenom linjerna.
    const small = d.area <= SMALL * full || (d.area / d.foot.size < THIN * full && d.area <= LINE_AREA * full);
    const won = new Set([...d.foot.keys()].filter((g) => out[g] === d.label));
    if (!won.size) {
      const best = [...d.foot].filter(([g, n]) => n >= MIN_COVER * full && (locked[g] < 0 || locked[g] === d.label)).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      if (!best) continue;
      take(best[0], d.label);
      won.add(best[0]);
    }
    // Bitarna dras ihop längs de maskor detaljen täcker mest, utan att ta maskor som en mindre detalj redan behöver.
    for (let round = 0; small && round < 24; round++) {
      const parts = pieces(won);
      if (parts.length < 2) break;
      const first = new Set(parts[0]);
      const goal = new Set(parts.slice(1).flat());
      const dist = new Map<number, number>();
      const prev = new Map<number, number>();
      const open = new Heap();
      parts[0].forEach((g) => (dist.set(g, 0), open.push(0, g)));
      let hit = -1;
      while (open.size) {
        const [dg, g] = open.pop();
        if (dg > (dist.get(g) ?? Infinity)) continue;
        if (goal.has(g)) {
          hit = g;
          break;
        }
        for (const q of neighbours(g, true)) {
          const n = d.foot.get(q) ?? 0;
          if (n < PATH_COVER * full || (locked[q] >= 0 && locked[q] !== d.label)) continue;
          const nd = dg + (out[q] === d.label ? 0 : 1 - n / full) + 1e-6;
          if (nd < (dist.get(q) ?? Infinity)) {
            dist.set(q, nd);
            prev.set(q, g);
            open.push(nd, q);
          }
        }
      }
      if (hit < 0) break;
      for (let g = hit; !first.has(g); g = prev.get(g)!) {
        take(g, d.label);
        won.add(g);
      }
    }
    if (small) for (const g of won) locked[g] = d.label;
  }

  // Rak text lägre än tio maskor ritas om med typsnittet.
  const texts: CrestTextResult[] = [];
  for (const t of opts.texts ?? []) texts.push(redraw(t));

  function redraw(t: CrestText): CrestTextResult {
    const res = (redrawn: boolean, cells: number, why?: string): CrestTextResult => ({ text: t.text, cells, redrawn, ...(why ? { why } : {}) });
    const [bx0, by0, bx1, by1] = [t.box[0] * w, t.box[1] * h, t.box[2] * w, t.box[3] * h];
    if (!(bx1 > bx0 && by1 > by0)) return res(false, 0, "ingen plats");
    // Sökytan: rutan märkesläsaren gav, med marginal för att den sällan är exakt.
    const m = (by1 - by0) * 0.35;
    const [sx0, sy0, sx1, sy1] = [Math.max(0, bx0 - m), Math.max(0, by0 - m), Math.min(w - 1, bx1 + m), Math.min(h - 1, by1 + m)];
    const inBox = (b: [number, number, number, number], [ax0, ay0, ax1, ay1]: number[]) => b[0] >= ax0 && b[1] >= ay0 && b[2] <= ax1 && b[3] <= ay1;
    // Bakgrunden är den färg som täcker mest av sökytan; textens färg den som täcker mest av resten inne i rutan.
    const tally = new Map<number, number>();
    for (let y = Math.round(sy0); y <= sy1; y++) for (let x = Math.round(sx0); x <= sx1; x++) tally.set(lab[y * w + x], (tally.get(lab[y * w + x]) ?? 0) + 1);
    const ground = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (ground === undefined || ground === T) return res(false, 0, "ingen bakgrund");
    const ink = new Map<number, number>();
    for (let y = Math.round(by0); y <= by1; y++) for (let x = Math.round(bx0); x <= bx1; x++) {
      const v = lab[y * w + x];
      if (v !== ground && v !== T) ink.set(v, (ink.get(v) ?? 0) + 1);
    }
    const color = [...ink].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (color === undefined) return res(false, 0, "ingen text i rutan");
    // Tecknen: ytor i textens färg som ligger helt i sökytan och når in i rutan.
    const glyphs = details.filter((d) => d.label === color && inBox(d.box, [sx0, sy0, sx1, sy1]) && d.box[2] >= bx0 && d.box[0] <= bx1 && d.box[3] >= by0 && d.box[1] <= by1);
    if (!glyphs.length) return res(false, 0, "hittade inte tecknen");
    const [gx0, gy0, gx1, gy1] = glyphs.reduce((b, d) => [Math.min(b[0], d.box[0]), Math.min(b[1], d.box[1]), Math.max(b[2], d.box[2]), Math.max(b[3], d.box[3])], [w, h, 0, 0]);
    const cells = (gy1 - gy0 + 1) / K;
    if (!t.straight) return res(false, cells, "texten står i en båge");
    if (cells >= CREST_TEXT_MIN) return res(false, cells);
    const set = setText(t.text.trim());
    if (!set || !set.dots.length) return res(false, cells, "tecken som typsnittet saknar");
    // Platsen: mitt på texten, i maskor. Den får vara bredare och högre än förut, men bara över bakgrunden och texten själv.
    const [cx, cy] = [(gx0 + gx1 + 1) / 2 / K, (gy0 + gy1 + 1) / 2 / K];
    const [x0, y0] = [Math.round(cx - set.width / 2), Math.round(cy - GLYPH_H / 2)];
    const mine = new Set<number>();
    for (const d of glyphs) for (const g of d.foot.keys()) mine.add(g);
    const room = (x: number, y: number) => x >= 0 && y >= 0 && x < nx && y < ny && (out[y + x * ny] === ground || (mine.has(x * ny + y) && out[x * ny + y] === color));
    for (let x = x0 - 1; x <= x0 + set.width; x++) for (let y = y0 - 1; y <= y0 + GLYPH_H; y++) if (!room(x, y)) return res(false, cells, "ryms inte");
    // Den gamla texten tas bort och den nya ritas.
    for (const g of mine)
      if (out[g] === color) {
        out[g] = ground;
        kept[g] = 0;
      }
    for (let x = x0 - 1; x <= x0 + set.width; x++) for (let y = y0 - 1; y <= y0 + GLYPH_H; y++) out[x * ny + y] = ground;
    for (const [dx, dy] of set.dots) {
      const g = (x0 + dx) * ny + y0 + dy;
      out[g] = color;
      kept[g] = 1;
    }
    return res(true, cells);
  }

  const cellsOut = new Int16Array(N);
  for (let g = 0; g < N; g++) cellsOut[g] = out[g] === T ? -1 : allowed[out[g]];
  return { cells: cellsOut, kept, nx, ny, texts };
}

/**
 * Märket i maskor som bild, som det ser ut stickat: maskan `cw` × `ch` bildelement (bredare än hög om bildens bredd går
 * längs halsduken), med ett svagt rutnät. Till märkesgranskaren.
 */
export async function crestPicture(c: CrestStitches, rgb: Rgb[], cw: number, ch: number, background: Rgb = [255, 255, 255]) {
  const [W, H] = [c.nx * cw, c.ny * ch];
  const px = Buffer.alloc(W * H * 3);
  for (let x = 0; x < c.nx; x++)
    for (let y = 0; y < c.ny; y++) {
      const v = c.cells[x * c.ny + y];
      const col = v < 0 ? background : rgb[v];
      for (let dy = 0; dy < ch; dy++)
        for (let dx = 0; dx < cw; dx++) {
          const i = ((y * ch + dy) * W + x * cw + dx) * 3;
          const f = dx === 0 || dy === 0 ? 0.88 : 1;
          px[i] = col[0] * f;
          px[i + 1] = col[1] * f;
          px[i + 2] = col[2] * f;
        }
    }
  return sharp(px, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}
