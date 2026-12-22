import sharp from "sharp";
import { VisaFel } from "@/lib/fel";

/**
 * Produkten frilagd ur ett studiofoto med jämn botten, utan AI: bottnen är det som hänger ihop med bildens kant, och
 * kanten räknas om bildpunkt för bildpunkt så att den varken får en vit rand eller blir taggig på en ny bakgrund.
 */

export type Frilagd = {
  /** Produkten som PNG med genomskinlig botten, beskuren till produkten. */
  png: Buffer;
  bredd: number;
  hojd: number;
  /** Var den satt i fotot, i andelar av det. */
  ruta: { x: number; y: number; w: number; h: number };
  /** Fotots egen skugga följde med som genomskinligt svart. */
  skugga: boolean;
};

export class IngenBotten extends VisaFel {}

/**
 * Fotots längsta sida när produkten friläggs. Produkten i en grupp är aldrig större än så, gränserna nedan är satta för
 * New Waves foton på 2 000 bildpunkter, och ett foto på 24 miljoner bildpunkter tar annars en gigabyte minne.
 */
export const MAX_FRILAGD = 2600;
/** Släpper fram andra anrop mellan stegen: servern svarar alla på samma tråd. */
export const andas = () => new Promise<void>((klar) => setImmediate(klar));

/** Ett tal eller en etta/nolla per bildpunkt. Typade fältens egna `from` med en funktion tar tio gånger så lång tid. */
function rakna(N: number, v: (p: number) => number): Float32Array {
  const ut = new Float32Array(N);
  for (let p = 0; p < N; p++) ut[p] = v(p);
  return ut;
}
function markera(N: number, v: (p: number) => boolean): Uint8Array {
  const ut = new Uint8Array(N);
  for (let p = 0; p < N; p++) ut[p] = v(p) ? 1 : 0;
  return ut;
}

/** Summan av bildpunkterna runt varje punkt inom `r`, i två svep. */
function ruta(src: Float32Array, W: number, H: number, r: number): Float32Array {
  const [mellan, ut] = [new Float32Array(W * H), new Float32Array(W * H)];
  for (let y = 0; y < H; y++) {
    let s = 0;
    for (let x = -r; x < W; x++) {
      if (x + r < W) s += src[y * W + x + r];
      if (x - r - 1 >= 0) s -= src[y * W + x - r - 1];
      if (x >= 0) mellan[y * W + x] = s;
    }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let y = -r; y < H; y++) {
      if (y + r < H) s += mellan[(y + r) * W + x];
      if (y - r - 1 >= 0) s -= mellan[(y - r - 1) * W + x];
      if (y >= 0) ut[y * W + x] = s;
    }
  }
  return ut;
}

/** Det största värdet inom `r` från varje punkt, i två svep. */
function storst(src: Float32Array, W: number, H: number, r: number): Float32Array {
  const svep = (fran: Float32Array, n: number, m: number, steg: number, rad: number) => {
    const ut = new Float32Array(W * H);
    const ko = new Int32Array(n);
    for (let l = 0; l < m; l++) {
      const b = l * rad;
      let [forst, sist] = [0, 0];
      for (let i = 0; i < n + r; i++) {
        if (i < n) {
          while (sist > forst && fran[b + ko[sist - 1] * steg] <= fran[b + i * steg]) sist--;
          ko[sist++] = i;
        }
        const j = i - r;
        if (j < 0) continue;
        while (ko[forst] < j - r) forst++;
        ut[b + j * steg] = fran[b + ko[forst] * steg];
      }
    }
    return ut;
  };
  return svep(svep(src, W, H, 1, W), H, W, W, 1);
}

/** Fyller från kanten (eller från `start`) genom det som är öppet, och `far` avgör varje steg när den finns. */
function franKanten(oppet: Uint8Array, W: number, H: number, start?: Uint8Array, far?: (fran: number, till: number) => boolean): Uint8Array {
  const ut = new Uint8Array(W * H);
  const ko = new Int32Array(W * H);
  let n = 0;
  if (start) for (let p = 0; p < W * H; p++) if (start[p]) (ut[p] = 1), (ko[n++] = p);
  const in_ = (p: number, fran = -1) => {
    if (!oppet[p] || ut[p] || (far && fran >= 0 && !far(fran, p))) return;
    ut[p] = 1;
    ko[n++] = p;
  };
  if (!start) {
    for (let x = 0; x < W; x++) {
      in_(x);
      in_((H - 1) * W + x);
    }
    for (let y = 0; y < H; y++) {
      in_(y * W);
      in_(y * W + W - 1);
    }
  }
  for (let i = 0; i < n; i++) {
    const p = ko[i];
    const x = p % W;
    if (x > 0) in_(p - 1, p);
    if (x < W - 1) in_(p + 1, p);
    if (p >= W) in_(p - W, p);
    if (p < W * (H - 1)) in_(p + W, p);
  }
  return ut;
}

/** De sammanhängande delarna: vilken del varje punkt hör till (0 = ingen) och hur stora de är. */
function delarna(inne: Uint8Array, W: number, H: number): { nr: Int32Array; antal: number[] } {
  const nr = new Int32Array(W * H);
  const antal = [0];
  const ko = new Int32Array(W * H);
  for (let start = 0; start < W * H; start++) {
    if (!inne[start] || nr[start]) continue;
    const id = antal.length;
    let n = 0;
    ko[n++] = start;
    nr[start] = id;
    for (let i = 0; i < n; i++) {
      const p = ko[i];
      const x = p % W;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W < W * H ? p + W : -1])
        if (q >= 0 && inne[q] && !nr[q]) {
          nr[q] = id;
          ko[n++] = q;
        }
    }
    antal.push(n);
  }
  return { nr, antal };
}

/**
 * Springan mellan ärmen och kroppen smalnar uppåt, och bottnen stannar där den blir för trång. Den följs hela vägen så
 * länge den har tyg i skugga på båda sidorna: ett utfrätt parti på ett vitt plagg har inte det.
 */
function foljSpringor(inne: Uint8Array, avstand: Float32Array, grans: number, W: number, H: number) {
  const max = Math.max(6, Math.round(W * 0.014));
  const smal = new Uint8Array(W * H);
  const ute = new Uint8Array(W * H);
  const vagg = (y: number, x: number, dit: number) => {
    for (let k = 0; k < 5; k++) if (x + dit * k >= 0 && x + dit * k < W && avstand[y * W + x + dit * k] > grans + 14) return true;
    return false;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!inne[p]) {
        ute[p] = 1;
        continue;
      }
      if (avstand[p] > grans) continue;
      let b = x;
      while (b < W && inne[y * W + b] && avstand[y * W + b] <= grans) b++;
      if (b - x <= max && vagg(y, x - 1, -1) && vagg(y, b, 1)) smal.fill(1, p, y * W + b);
      x = b - 1;
    }
  const n = franKanten(smal, W, H, ute);
  for (let p = 0; p < W * H; p++) if (inne[p] && n[p]) inne[p] = 0;
}

/** Når produkten fotots kant? En skugga får göra det: den tonas ut. */
function iFotokanten(inne: Uint8Array, W: number, H: number): boolean {
  for (let p = 0; p < W * H; p++) if (inne[p] && (p % W <= 1 || p % W >= W - 2 || p < 2 * W || p >= (H - 2) * W)) return true;
  return false;
}

/** Hålen genom produkten: bottnen inne i ett handtag eller mellan två fransar, som inte hänger ihop med kanten. */
function oppnaHal(inne: Uint8Array, avstand: Float32Array, stark: Float32Array, grans: number, W: number, H: number, ljus: boolean) {
  const lika = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) lika[p] = inne[p] && avstand[p] <= Math.max(grans * 0.6, 0.12 * stark[p]) ? 1 : 0;
  const { nr, antal } = delarna(lika, W, H);
  if (antal.length < 2) return;
  // Runt ett hål är produkten tydligt mörkare än bottnen; runt en blank fläck på ett vitt plagg är den det inte.
  const [tydlig, n, summa] = [new Int32Array(antal.length), new Int32Array(antal.length), new Float64Array(antal.length)];
  // Mellan en mörk produkt och hålet kan det ligga en mjuk skugga: då ser vi efter en bit längre in också.
  const langre = ljus ? 0 : Math.round(Math.max(W, H) * 0.02);
  for (let p = W; p < W * (H - 1); p++)
    if (lika[p])
      for (const [q, dit] of [[p - 4, -1], [p + 4, 1], [p - 4 * W, -W], [p + 4 * W, W]])
        if (q >= 0 && q < W * H && !lika[q]) {
          const l = p + dit * langre;
          const v = langre && l >= 0 && l < W * H ? Math.max(avstand[q], avstand[l]) : avstand[q];
          n[nr[p]]++;
          summa[nr[p]] += v;
          if (v > 14) tydlig[nr[p]]++;
        }
  // Ett handtags hål är brett. En smal, lång remsa på ett vitt plagg är tyget intill dragkedjan eller en söm.
  const ruta = antal.map(() => [W, H, 0, 0]);
  if (ljus)
    for (let p = 0; p < W * H; p++)
      if (lika[p]) {
        const r = ruta[nr[p]];
        const [x, y] = [p % W, (p / W) | 0];
        [r[0], r[1], r[2], r[3]] = [Math.min(r[0], x), Math.min(r[1], y), Math.max(r[2], x), Math.max(r[3], y)];
      }
  const brett = (i: number) => !ljus || antal[i] / Math.max(1, ruta[i][2] - ruta[i][0], ruta[i][3] - ruta[i][1]) > Math.max(W, H) * 0.022;
  const minst = (W * H) / 1500;
  const hal = antal.map((a, i) => i > 0 && a >= minst && tydlig[i] > n[i] * 0.6 && summa[i] > n[i] * 24 && brett(i));
  for (let p = 0; p < W * H; p++) if (lika[p] && hal[nr[p]]) inne[p] = 0;
}

/**
 * Fotots egen skugga på bottnen: grå, mjuk och utan kant, i anslutning till bottnen. Den följer med som genomskinligt
 * svart i stället för som en ljus platta under produkten. Null när det inte går att skilja den från produkten.
 */
function skuggan(px: Buffer, bg: number[], avstand: Float32Array, inne: Uint8Array, W: number, H: number): Uint8Array | null {
  const gra = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) gra[p] = (px[p * 3] + px[p * 3 + 1] + px[p * 3 + 2]) / 3;
  const jamn = ruta(gra, W, H, 2).map((v) => v / 25);
  const kant = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const [r, g, b] = [px[p * 3] - bg[0], px[p * 3 + 1] - bg[1], px[p * 3 + 2] - bg[2]];
      const dx = x > 1 && x < W - 2 ? Math.abs(jamn[p + 2] - jamn[p - 2]) : 0;
      const dy = y > 1 && y < H - 2 ? Math.abs(jamn[p + 2 * W] - jamn[p - 2 * W]) : 0;
      kant[p] = Math.max(r, g, b) - Math.min(r, g, b) > 9 || avstand[p] > 130 ? 99 : Math.max(dx + dy, Math.abs(gra[p] - jamn[p]) * 2.5);
    }
  let [y0, y1, produkt] = [H, 0, 0];
  const ute = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) {
    ute[p] = inne[p] ? 0 : 1;
    if (!inne[p]) continue;
    produkt++;
    y0 = Math.min(y0, Math.floor(p / W));
    y1 = Math.max(y1, Math.floor(p / W));
  }
  // Så mjuk som skuggan är: en ljus produkt mot en ljus skugga har en svagare kant och kräver en strängare gräns.
  for (const grans of [6, 4, 2.6]) {
    const nara = ruta(kant.map((k) => (k > grans ? 1 : 0)), W, H, 1);
    const s = franKanten(markera(W * H, (p) => nara[p] === 0), W, H, ute);
    let [n, under, morkast] = [0, 0, 0];
    for (let p = 0; p < W * H; p++)
      if (inne[p] && s[p]) {
        n++;
        if (p / W > y0 + (y1 - y0) * 0.6) under++;
        if (avstand[p] > morkast) morkast = avstand[p];
      } else s[p] = 0;
    // En skugga ligger under produkten, är mindre än den och mörknar in mot den. Annars är det produkten själv.
    if (n > 40 && n < produkt * 0.25 && under > n * 0.9 && morkast > 22) return s;
  }
  return null;
}

/**
 * Skuggan intill en mörk eller färgad produkt: bottnens egen färg fast mörkare, klart ljusare än produkten bredvid, och
 * med en kant som tonar ut mot bottnen. Ett ljust parti på produkten – en mudd, ett lock – har en skarp kant och blir kvar.
 */
function skugganIntill(px: Buffer, bg: number[], avstand: Float32Array, inne: Uint8Array, W: number, H: number): Uint8Array | null {
  const N = W * H;
  const jamn = [0, 1, 2].map((c) => ruta(rakna(N, (p) => px[p * 3 + c]), W, H, 2).map((v) => v / 25));
  const [mork, andel] = [new Float32Array(N), new Float32Array(N)];
  const ute = new Uint8Array(N);
  const intill = storst(avstand, W, H, Math.max(9, Math.round(Math.max(W, H) * 0.05)));
  let [y0, y1, produkt] = [H, 0, 0];
  for (let p = 0; p < N; p++) {
    const [r, g, b] = [255 - (255 * jamn[0][p]) / Math.max(1, bg[0]), 255 - (255 * jamn[1][p]) / Math.max(1, bg[1]), 255 - (255 * jamn[2][p]) / Math.max(1, bg[2])];
    mork[p] = Math.max(r, g, b);
    // Hur mörk punkten är mot produkten intill. Har den en egen färg, eller är ljusare än bottnen, är den inte skugga.
    andel[p] = mork[p] > 0 && mork[p] - Math.min(r, g, b) < 12 + 0.15 * mork[p] ? mork[p] / Math.max(1, intill[p]) : 1;
    if (!inne[p]) {
      ute[p] = 1;
      continue;
    }
    produkt++;
    const y = (p / W) | 0;
    [y0, y1] = [Math.min(y0, y), Math.max(y1, y)];
  }
  // Över några bildpunkter stiger en skugga med en del av sitt värde, en kant på produkten med hela.
  const langt = Math.max(W, H) > 1400 ? 3 : 2;
  // En ljus produkt går inte att skilja från sin skugga på det här sättet: den prövas nerifrån (skugganUnder). Det som är
  // nästan vitt räknas inte: det kan vara bottnen inne i ett band.
  const fordelning = new Int32Array(256);
  for (let p = 0; p < N; p++) if (inne[p] && mork[p] > 30) fordelning[Math.min(255, Math.round(mork[p]))]++;
  let [mitt, kvar] = [0, fordelning.reduce((n, v) => n + v, 0) / 2];
  while (mitt < 255 && (kvar -= fordelning[mitt]) > 0) mitt++;
  if (mitt < 90) return null;
  const lutning = (p: number, steg: number) => (p - langt * steg >= 0 && p + langt * steg < N ? Math.abs(mork[p + langt * steg] - mork[p - langt * steg]) : 0);
  const skarp = markera(N, (p) => Math.max(lutning(p, 1), lutning(p, W)) >= Math.max(9, 0.5 * mork[p]));
  // En grå produkt ligger nära sin skugga: går det inte att skilja dem åt med den vida gränsen prövas en snävare.
  for (const grans of [0.5, 0.35]) {
    // Från bottnen och in: skuggan mörknar mot produkten. Det som är ljusare innanför en mörkare skugga är produkten.
    const s = franKanten(markera(N, (p) => inne[p] === 1 && andel[p] < grans), W, H, ute, (fran, till) => (ute[fran] ? !skarp[till] : mork[till] > mork[fran] - 2));
    for (let p = 0; p < N; p++) if (ute[p]) s[p] = 0;
    const { nr, antal } = delarna(s, W, H);
    const [under, rand, mjuk] = [new Float64Array(antal.length), new Float64Array(antal.length), new Float64Array(antal.length)];
    for (let p = W; p < N - W; p++) {
      if (!s[p]) continue;
      if (p / W > y0 + (y1 - y0) * 0.55) under[nr[p]]++;
      if (!ute[p - 1] && !ute[p + 1] && !ute[p - W] && !ute[p + W]) continue;
      rand[nr[p]]++;
      if (!skarp[p]) mjuk[nr[p]]++;
    }
    // Under produkten räcker det att en del av kanten tonar ut; vid sidan om, i sned belysning, ska det mesta göra det.
    const ar = antal.map((n, i) => i > 0 && n > produkt * 0.0005 && n < produkt * 0.45 && mjuk[i] > rand[i] * (under[i] > n * 0.8 ? 0.3 : 0.6));
    if (!ar.some(Boolean)) continue;
    for (let p = 0; p < N; p++) if (s[p] && !ar[nr[p]]) s[p] = 0;
    // Precis där en mörk produkt står är skuggan nästan lika mörk som den: den följs dit en liten bit, så länge den
    // mörknar mjukt. En grå produkt går inte att skilja från sin skugga så nära.
    const djup = Math.round(Math.max(W, H) * 0.1);
    let front: number[] = [];
    for (let p = W; p < N - W; p++) if (s[p] && p / W > y0 + (y1 - y0) * 0.55) front.push(p);
    for (let steg = 0; steg < djup && front.length; steg++) {
      const nasta: number[] = [];
      for (const p of front)
        for (const q of [p - 1, p + 1, p - W, p + W])
          if (q > W && q < N - W && inne[q] && !s[q] && andel[q] < 0.8 && (intill[q] > 150 || mork[q] < 45) && !skarp[q] && mork[q] > mork[p] - 1) {
            s[q] = 1;
            nasta.push(q);
          }
      front = nasta;
    }
    // En vit mudd eller botten på en mörk produkt: nerifrån sett blir skuggan tvärt ljusare igen, och ovanför fortsätter
    // produkten. Det däremellan är produkten, också den smala rand som liknade bottnen intill det mörka.
    const glipa = Math.round(H * 0.02);
    for (let x = 0; x < W; x++) {
      let [fran, tomt] = [-1, 0];
      for (let y = H - 1; y > 0; y--) {
        const p = y * W + x;
        if (fran < 0) {
          if (s[p] && skarp[p] && p + 2 * langt * W < N && s[p + langt * W] && s[p + 2 * langt * W] && mork[p - langt * W] < mork[p + langt * W] - Math.max(9, 0.4 * mork[p + langt * W])) fran = p;
        } else if (inne[p] && !s[p]) {
          for (let q = p + W; q <= fran; q += W) (s[q] = 0), (inne[q] = 1);
          [fran, tomt] = [-1, 0];
        } else if (!s[p] && ++tomt > glipa) [fran, tomt] = [-1, 0];
      }
    }
    return s;
  }
  return null;
}

/**
 * Skuggan under en ljus produkt på en ljus botten: den mörknar in mot produkten och är som mörkast precis där den står.
 * Från bottnen under produkten följs den så länge det blir mörkare, högst en liten bit upp: produkten själv är ljusare
 * igen och blir kvar.
 */
function skugganUnder(px: Buffer, bg: number[], inne: Uint8Array, W: number, H: number): Uint8Array | null {
  const N = W * H;
  const r = Math.max(2, Math.round(Math.max(W, H) / 500));
  const jamn = [0, 1, 2].map((c) => ruta(rakna(N, (p) => 255 * (1 - px[p * 3 + c] / Math.max(1, bg[c]))), W, H, r).map((v) => v / (2 * r + 1) ** 2));
  const mork = new Float32Array(N);
  const gra = new Uint8Array(N);
  const lagst = new Int32Array(W);
  let [y0, y1, produkt] = [H, 0, 0];
  for (let p = 0; p < N; p++) {
    const [a, b, c] = [jamn[0][p], jamn[1][p], jamn[2][p]];
    mork[p] = (a + b + c) / 3;
    gra[p] = Math.max(a, b, c) - Math.min(a, b, c) < 12 ? 1 : 0;
    if (!inne[p]) continue;
    produkt++;
    const y = (p / W) | 0;
    [y0, y1] = [Math.min(y0, y), Math.max(y1, y)];
    lagst[p % W] = y;
  }
  const hogst = (y1 - y0) * 0.04;
  const s = new Uint8Array(N);
  const ko: number[] = [];
  for (let p = Math.round(y0 + (y1 - y0) * 0.85) * W; p < N - W; p++) if (!inne[p] && inne[p - W]) ko.push(p);
  let [n, morkast] = [0, 0];
  for (let i = 0; i < ko.length; i++) {
    const p = ko[i];
    for (const q of [p - 1, p + 1, p - W, p + W])
      if (q > W && q < N - W && inne[q] && !s[q] && gra[q] && lagst[q % W] - ((q / W) | 0) < hogst && mork[q] > mork[p] - 0.15) {
        s[q] = 1;
        n++;
        morkast = Math.max(morkast, mork[q]);
        ko.push(q);
      }
  }
  return n > produkt * 0.0005 && n < produkt * 0.15 && morkast > 12 ? s : null;
}

/**
 * Frilägger produkten. Kastar `IngenBotten` när fotot inte har en jämn botten runt om (en person, en miljö) eller när
 * produkten går ut i kanten: då går fotot bara att använda som det är. `skugga`: fotot kan ha en egen skugga på bottnen.
 */
export async function frilagg(foto: Buffer, o: { skugga?: boolean } = {}): Promise<Frilagd> {
  const { data: px, info } = await sharp(foto).rotate().resize({ width: MAX_FRILAGD, height: MAX_FRILAGD, fit: "inside", withoutEnlargement: true }).toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [W, H] = [info.width, info.height];
  const N = W * H;
  // Bottnens färg: medianen längs kanten, och hur jämn den är.
  const kant: number[] = [];
  for (let x = 0; x < W; x += 2) kant.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y += 2) kant.push(y * W, y * W + W - 1);
  const median = (c: number) => kant.map((p) => px[p * 3 + c]).sort((a, b) => a - b)[kant.length >> 1];
  const bg = [median(0), median(1), median(2)];
  const avstand = new Float32Array(N);
  for (let p = 0; p < N; p++) avstand[p] = Math.max(Math.abs(px[p * 3] - bg[0]), Math.abs(px[p * 3 + 1] - bg[1]), Math.abs(px[p * 3 + 2] - bg[2]));
  const iKanten = kant.map((p) => avstand[p]).sort((a, b) => a - b);
  if (iKanten.filter((v) => v <= 10).length < kant.length * 0.97) throw new IngenBotten("Fotot har ingen jämn bakgrund runt produkten.");
  const grans = Math.max(4, iKanten[Math.floor(kant.length * 0.95)] + 3);

  // Öppet är det som liknar bottnen, i förhållande till hur mörk produkten är intill: JPEG-störningen runt en svart kant
  // är starkare än hela kanten på ett vitt plagg. En smal springa släpper inte igenom.
  await andas();
  const stark = storst(avstand, W, H, 9);
  const stangt = new Float32Array(N);
  let [antal, tydligt] = [0, 0];
  for (let p = 0; p < N; p++)
    if (avstand[p] > Math.max(grans, 0.16 * stark[p])) {
      stangt[p] = 1;
      antal++;
      if (avstand[p] > 60) tydligt++;
    }
  await andas();
  const springa = tydligt > antal * 0.6 ? 1 : 2;
  const nara = ruta(stangt, W, H, springa);
  const oppet = new Uint8Array(N);
  for (let p = 0; p < N; p++) oppet[p] = nara[p] === 0 ? 1 : 0;
  await andas();
  const fylld = franKanten(oppet, W, H);
  // Tillbaka till kanten: bottnen växer de bildpunkter den stannade före, steg för steg, så att den inte hoppar över en
  // tunn kant och in i ett utfrätt parti på ett vitt plagg.
  const inne = markera(N, (p) => fylld[p] === 0);
  let rand: number[] = [];
  for (let p = 0; p < N; p++) if (fylld[p] && ((p % W && !fylld[p - 1]) || (p % W < W - 1 && !fylld[p + 1]) || (p >= W && !fylld[p - W]) || (p < N - W && !fylld[p + W]))) rand.push(p);
  for (let steg = 0; steg <= springa; steg++) {
    const nasta: number[] = [];
    for (const p of rand)
      for (const q of [p % W ? p - 1 : -1, p % W < W - 1 ? p + 1 : -1, p - W, p + W < N ? p + W : -1])
        if (q >= 0 && inne[q] && !stangt[q]) {
          inne[q] = 0;
          nasta.push(q);
        }
    rand = nasta;
  }
  await andas();
  // Damm och reflexer på bottnen utgår: allt som är mindre än två procent av produkten.
  const utanDamm = (tillSkugga?: Uint8Array) => {
    const d = delarna(inne, W, H);
    const minst = Math.max(...d.antal) * 0.02;
    for (let p = 0; p < N; p++)
      if (inne[p] && d.antal[d.nr[p]] < minst) {
        inne[p] = 0;
        if (tillSkugga) tillSkugga[p] = 1;
      }
  };
  utanDamm();
  await andas();
  // Ett vitt plaggs kant kan vara utfrätt av ljuset: en springa på några bildpunkter i kanten är plagget, inte bottnen.
  if (springa === 2) {
    const vaxt = ruta(Float32Array.from(inne), W, H, 3).map((v) => (v > 0 ? 1 : 0));
    const krympt = ruta(vaxt, W, H, 3);
    for (let p = 0; p < N; p++) if (krympt[p] >= 49) inne[p] = 1;
    // Och kanten är trappig av bildens komprimering: varje punkt följer flertalet omkring sig.
    const flertal = ruta(Float32Array.from(inne), W, H, 4);
    for (let p = 0; p < N; p++) inne[p] = flertal[p] > 40 ? 1 : 0;
  }
  await andas();
  foljSpringor(inne, avstand, grans, W, H);
  await andas();
  oppnaHal(inne, avstand, stark, grans, W, H, springa === 2);
  await andas();
  // En mörk produkts skugga känns igen på ett sätt, en ljus produkts på två andra: det första som hittar en gäller.
  let skugga: Uint8Array | null = null;
  if (o.skugga && springa === 1) skugga = skugganIntill(px, bg, avstand, inne, W, H);
  await andas();
  if (o.skugga && !skugga) skugga = skuggan(px, bg, avstand, inne, W, H);
  await andas();
  if (o.skugga && !skugga) skugga = skugganUnder(px, bg, inne, W, H);
  if (skugga) {
    for (let p = 0; p < N; p++) if (skugga[p]) inne[p] = 0;
    // Randen närmast produkten är för brant för att räknas som mjuk, men är fortfarande skugga: mycket ljusare än
    // produkten intill.
    let intill: number[] = [];
    for (let p = W; p < N - W; p++) if (skugga[p] && (inne[p - 1] || inne[p + 1] || inne[p - W] || inne[p + W])) intill.push(p);
    for (let steg = 0; steg < 7; steg++) {
      const nasta: number[] = [];
      for (const p of intill)
        for (const q of [p - 1, p + 1, p - W, p + W])
          if (q > W && q < N - W && inne[q] && avstand[q] < 0.55 * stark[q] && avstand[q] > avstand[p] - 6) {
            inne[q] = 0;
            skugga[q] = 1;
            nasta.push(q);
          }
      intill = nasta;
    }
    // Skuggans yttersta rand hör till skuggan, inte till produkten.
    utanDamm(skugga);
    // Den ljusare skuggan intill en mörk kant räknades först som botten.
    const naraSkugga = ruta(Float32Array.from(skugga), W, H, 11);
    for (let p = 0; p < N; p++) if (!inne[p] && naraSkugga[p] > 0 && avstand[p] > 2) skugga[p] = 1;
  }

  let [x0, y0, x1, y1] = [W, H, -1, -1];
  for (let p = 0; p < N; p++)
    if (inne[p] || skugga?.[p]) {
      const [x, y] = [p % W, Math.floor(p / W)];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  if (x1 < 0) throw new IngenBotten("Produkten syns inte mot bakgrunden.");
  if (iFotokanten(inne, W, H)) throw new IngenBotten("Produkten går ut i fotots kant.");

  await andas();
  // Produktens egen färg vid kanten: medelvärdet av det som ligger några bildpunkter in.
  const R = Math.max(2, Math.round(Math.max(W, H) / 700));
  const inre = new Float32Array(N);
  const inneSumma = ruta(Float32Array.from(inne), W, H, R);
  const hel = (2 * R + 1) ** 2;
  for (let p = 0; p < N; p++) inre[p] = inneSumma[p] >= hel ? 1 : 0;
  const v = ruta(inre, W, H, 2 * R + 1);
  const egen = [0, 1, 2].map((c) => ruta(rakna(N, (p) => (inre[p] ? px[p * 3 + c] : 0)), W, H, 2 * R + 1));

  await andas();
  const m = 2;
  const [L, T] = [Math.max(0, x0 - m), Math.max(0, y0 - m)];
  const [B, HO] = [Math.min(W - 1, x1 + m) - L + 1, Math.min(H - 1, y1 + m) - T + 1];
  const tona = Math.max(W, H) * 0.04;
  const ut = Buffer.alloc(B * HO * 4);
  for (let j = 0; j < HO; j++)
    for (let i = 0; i < B; i++) {
      const p = (T + j) * W + L + i;
      const o4 = (j * B + i) * 4;
      const c = [px[p * 3], px[p * 3 + 1], px[p * 3 + 2]];
      let a = inne[p];
      let farg = c;
      // Kanten: hur mycket av produktens färg som finns i bildpunkten, resten är bottnen.
      if (!inre[p] && inneSumma[p] > 0 && v[p] > 0) {
        const f = [egen[0][p] / v[p], egen[1][p] / v[p], egen[2][p] / v[p]];
        const langd = (f[0] - bg[0]) ** 2 + (f[1] - bg[1]) ** 2 + (f[2] - bg[2]) ** 2;
        // Ett vitt plagg liknar bottnen så mycket att färgen inte räcker: då avgör formen.
        const efterFarg = springa === 1 && langd > 2700;
        const andel = langd > 200 ? ((c[0] - bg[0]) * (f[0] - bg[0]) + (c[1] - bg[1]) * (f[1] - bg[1]) + (c[2] - bg[2]) * (f[2] - bg[2])) / langd : 1;
        if (efterFarg) {
          // Utanför produkten räknas bara tydliga kantpunkter: resten är störningar i fotot.
          a = Math.max(0, Math.min(1, inne[p] ? andel : (andel - 0.08) / 0.92));
        } else {
          a = inne[p] ? Math.max(0, Math.min(1, (inneSumma[p] / hel - 0.28) / 0.34)) : 0;
          // En ljus produkt som inte är vit: bottnen som lyser i kanten byts mot produktens egen färg.
          if (andel < 0.85) farg = f;
        }
        if (efterFarg && a < 0.999 && a > 0.02) farg = c.map((k, n) => Math.max(0, Math.min(255, (k - (1 - a) * bg[n]) / a))).map((k, n) => (a < 0.5 ? k * a * 2 + f[n] * (1 - a * 2) : k));
      }
      if (skugga?.[p] && a < 0.5) {
        const mork = 1 - (c[0] + c[1] + c[2]) / Math.max(1, bg[0] + bg[1] + bg[2]);
        const tillKanten = Math.min(L + i, W - 1 - L - i, T + j, H - 1 - T - j);
        [a, farg] = [Math.max(0, Math.min(0.75, mork)) * Math.min(1, tillKanten / tona), [0, 0, 0]];
      }
      ut[o4] = farg[0];
      ut[o4 + 1] = farg[1];
      ut[o4 + 2] = farg[2];
      ut[o4 + 3] = Math.round(255 * a);
    }
  await andas();
  const png = await sharp(ut, { raw: { width: B, height: HO, channels: 4 } }).png({ compressionLevel: 6 }).toBuffer();
  return { png, bredd: B, hojd: HO, ruta: { x: L / W, y: T / H, w: B / W, h: HO / H }, skugga: Boolean(skugga) };
}
