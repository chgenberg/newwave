import { Potrace } from "potrace";
import sharp from "sharp";
import { deltaE2000, hexToLab, type Lab } from "@/lib/pantone";

/**
 * Motivet som jämna färgytor: från en bild till ett rutnät där varje punkt har en av få färger, och därifrån till
 * vektor. Används för tekniker som arbetar med hela färger – broderi, vävda emblem, gravyr och tampongtryck.
 */

/** Ingen färg: genomskinligt, eller utanför motivet. */
export const TOM = 255;
/** `pxPerMm`: bildpunkter per millimeter på produkten. Rutnätet har alltid en tom kant runt motivet. */
export type Rutnat = { w: number; h: number; pxPerMm: number; falt: Uint8Array; farger: string[] };

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const hexAv = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
export const skillnad = (a: string, b: string) => deltaE2000(hexToLab(a), hexToLab(b));

type Grupp = { hex: string; lab: Lab; antal: number; fast: boolean };

/**
 * Färgerna i bilden, de största först: punkter i jämna ytor räknas, kanternas mellanfärger inte. Färger som ligger nära
 * varandra räknas som en. `fasta` är färger som finns från början, t.ex. emblemets botten.
 */
function fargerna(px: Buffer, w: number, h: number, fasta: string[]): Grupp[] {
  const antal = new Map<number, number>();
  const v = (i: number) => (px[i + 3] < 200 ? -1 : ((px[i] >> 2) << 12) | ((px[i + 1] >> 2) << 6) | (px[i + 2] >> 2));
  let raknade = 0;
  const rakna = (alla: boolean) => {
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        const c = v(i);
        if (c < 0 || (!alla && (c !== v(i - 4) || c !== v(i - w * 4)))) continue;
        antal.set(c, (antal.get(c) ?? 0) + 1);
        raknade++;
      }
  };
  rakna(false);
  if (raknade < w * h * 0.01) {
    antal.clear();
    raknade = 0;
    rakna(true);
  }
  const grupper: Grupp[] = fasta.map((hex) => ({ hex, lab: hexToLab(hex), antal: 0, fast: true }));
  for (const [c, n] of [...antal].sort((a, b) => b[1] - a[1]).slice(0, 4000)) {
    const hex = hexAv((((c >> 12) & 63) * 255) / 63, (((c >> 6) & 63) * 255) / 63, ((c & 63) * 255) / 63);
    const lab = hexToLab(hex);
    let bast: Grupp | null = null;
    let minst = 8;
    for (const g of grupper) {
      const d = deltaE2000(lab, g.lab);
      if (d < minst) [minst, bast] = [d, g];
    }
    if (bast) bast.antal += n;
    else if (grupper.length < 40) grupper.push({ hex, lab, antal: n, fast: false });
  }
  return grupper.filter((g) => g.fast || g.antal >= Math.max(4, raknade * 0.004)).sort((a, b) => b.antal - a.antal);
}

/** Slår ihop de färger som förlorar minst på det, tills de är högst `hogst`. De fasta slås aldrig ihop med varandra. */
function slaIhop(alla: Grupp[], hogst: number): { kvar: Grupp[]; till: Map<Grupp, Grupp> } {
  const kvar = alla.map((g) => ({ ...g }));
  const till = new Map(alla.map((g, i) => [g, kvar[i]]));
  while (kvar.length > hogst) {
    let [bi, bj, kostnad] = [-1, -1, Infinity];
    for (let i = 0; i < kvar.length; i++)
      for (let j = 0; j < kvar.length; j++) {
        // i går upp i j: den mindre i den större, eller i en fast färg.
        if (i === j || kvar[i].fast || (!kvar[j].fast && kvar[j].antal < kvar[i].antal)) continue;
        const k = (kvar[i].antal + 1) * deltaE2000(kvar[i].lab, kvar[j].lab);
        if (k < kostnad) [bi, bj, kostnad] = [i, j, k];
      }
    if (bi < 0) break;
    const [bort, mal] = [kvar[bi], kvar[bj]];
    mal.antal += bort.antal;
    for (const [g, m] of till) if (m === bort) till.set(g, mal);
    kvar.splice(bi, 1);
  }
  return { kvar, till };
}

/** Bildens innehåll: rutan runt det som syns. Null när bilden är tom. */
export async function innehall(png: Buffer): Promise<{ left: number; top: number; width: number; height: number } | null> {
  const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[y * w + x] >= 60) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  return x1 < 0 ? null : { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** Avståndet från motivets mitt till dess yttersta synliga punkt, genom motivets höjd: ett runt märke fyller ett runt emblem bättre än ett fyrkantigt. */
export async function motivetsRadie(png: Buffer, ruta: { left: number; top: number; width: number; height: number }): Promise<number> {
  const { data, info } = await sharp(png).extract(ruta).resize(240, 240, { fit: "inside" }).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const [cx, cy] = [info.width / 2, info.height / 2];
  let langst = 0;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++) if (data[y * info.width + x] > 40) langst = Math.max(langst, Math.hypot(Math.abs(x + 0.5 - cx) + 0.5, Math.abs(y + 0.5 - cy) + 0.5));
  return (langst || Math.hypot(cx, cy)) / info.height;
}

const KANT = 2;

/** Bilden i sitt innehåll, i `breddPx` punkters bredd, som råa punkter med en tom kant runt. */
async function raster(png: Buffer, breddPx: number) {
  const ruta = await innehall(png);
  if (!ruta) return null;
  const { data, info } = await sharp(png)
    .extract(ruta)
    .resize({ width: Math.max(8, Math.round(breddPx)), fit: "inside" })
    .extend({ top: KANT, bottom: KANT, left: KANT, right: KANT, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/**
 * Motivet i högst `hogst` färger. `fran` är hur många färger det hade, så att den som läser beskedet ser vad som
 * ändrades. Kanternas mellanfärger får färgen de gränsar till, så att inga smala ränder uppstår.
 */
export async function tillRutnat(png: Buffer, breddMm: number, pxPerMm: number, hogst: number, fasta: string[] = []): Promise<{ nat: Rutnat; fran: number } | null> {
  const r = await raster(png, breddMm * pxPerMm);
  if (!r) return null;
  const { data, w, h } = r;
  const alla = fargerna(data, w, h, fasta);
  if (!alla.length) return null;
  const { kvar, till } = slaIhop(alla, Math.max(1, Math.max(hogst, fasta.length)));
  const palett = alla.map((g) => ({ c: rgb(g.hex), i: kvar.indexOf(till.get(g)!) }));
  const falt = new Uint8Array(w * h).fill(TOM);
  // De säkra punkterna får sin färg; de osäkra (kanterna) tar den från närmaste säkra granne.
  const osakra: number[] = [];
  const minns = new Map<number, number>();
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    if (data[i + 3] < 128) continue;
    const nyckel = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    let traff = minns.get(nyckel);
    if (traff === undefined) {
      let [bast, d] = [0, Infinity];
      for (const { c, i: k } of palett) {
        const e = (c[0] - data[i]) ** 2 + (c[1] - data[i + 1]) ** 2 + (c[2] - data[i + 2]) ** 2;
        if (e < d) [bast, d] = [k, e];
      }
      traff = d <= 900 ? bast : bast + 100;
      minns.set(nyckel, traff);
    }
    if (traff < 100 && data[i + 3] >= 200) falt[p] = traff;
    else osakra.push(p);
  }
  let vantar = osakra;
  for (let varv = 0; varv < 6 && vantar.length; varv++) {
    const nasta: number[] = [];
    const satt: [number, number][] = [];
    for (const p of vantar) {
      const rost = [falt[p - 1], falt[p + 1], falt[p - w], falt[p + w]].filter((f) => f !== TOM && f !== undefined);
      if (!rost.length) nasta.push(p);
      else satt.push([p, rost.sort((a, b) => rost.filter((x) => x === b).length - rost.filter((x) => x === a).length)[0]]);
    }
    for (const [p, f] of satt) falt[p] = f;
    vantar = nasta;
  }
  // Det som ligger långt från en säker punkt (en toning) får sin närmaste färg.
  for (const p of vantar) {
    const i = p * 4;
    const t = minns.get((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    if (t !== undefined) falt[p] = t % 100;
  }
  return { nat: { w, h, pxPerMm: (w - 2 * KANT) / breddMm, falt, farger: kvar.map((g) => g.hex) }, fran: alla.length };
}

/**
 * Motivet i en enda ton, för gravyr och tampongtryck: mörka partier tas med och ljusa inte, med gränsen mitt emellan
 * motivets mörka och ljusa partier. Ett motiv i en enda ton tas med helt.
 */
export async function tillEnTon(png: Buffer, breddMm: number, pxPerMm: number, hex: string): Promise<Rutnat | null> {
  const r = await raster(png, breddMm * pxPerMm);
  if (!r) return null;
  const { data, w, h } = r;
  const lum = (i: number) => (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
  const hist = new Array<number>(101).fill(0);
  let n = 0;
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] >= 128) {
      hist[Math.round(lum(i) * 100)]++;
      n++;
    }
  const vid = (del: number) => {
    let sedda = 0;
    for (let v = 0; v <= 100; v++) if ((sedda += hist[v]) >= del * n) return v / 100;
    return 1;
  };
  const [lag, hog] = [vid(0.05), vid(0.95)];
  const grans = hog - lag < 0.2 ? 2 : (lag + hog) / 2;
  const falt = new Uint8Array(w * h).fill(TOM);
  for (let p = 0; p < w * h; p++) if (data[p * 4 + 3] >= 128 && lum(p * 4) < grans) falt[p] = 0;
  return { w, h, pxPerMm: (w - 2 * KANT) / breddMm, falt, farger: [hex] };
}

// ── Avstånd ─────────────────────────────────────────────────────────────────

/** Vägda steg (3 rakt, 4 snett), delat med 3 ger bildpunkter. */
const [RAKT, SNETT] = [3, 4];

/**
 * Avståndet inom varje färgyta, i tredjedels bildpunkter: till närmaste punkt med en annan färg (`fran` null), eller
 * till närmaste punkt i samma yta där `fran` är 1.
 */
function avstand({ w, h, falt }: Pick<Rutnat, "w" | "h" | "falt">, fran: Uint8Array | null): Uint16Array {
  const MAX = 60_000;
  const d = new Uint16Array(w * h).fill(MAX);
  const inat = (p: number, q: number, steg: number) => {
    if (falt[q] === falt[p]) {
      if (d[q] + steg < d[p]) d[p] = d[q] + steg;
    } else if (!fran && steg < d[p]) d[p] = steg;
  };
  if (fran) for (let p = 0; p < d.length; p++) if (fran[p]) d[p] = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (falt[p] === TOM || d[p] === 0) continue;
      inat(p, p - 1, RAKT);
      inat(p, p - w, RAKT);
      inat(p, p - w - 1, SNETT);
      inat(p, p - w + 1, SNETT);
    }
  for (let y = h - 2; y > 0; y--)
    for (let x = w - 2; x > 0; x--) {
      const p = y * w + x;
      if (falt[p] === TOM || d[p] === 0) continue;
      inat(p, p + 1, RAKT);
      inat(p, p + w, RAKT);
      inat(p, p + w + 1, SNETT);
      inat(p, p + w - 1, SNETT);
    }
  return d;
}

export type Smalt = {
  /** Andelen av motivets yta som är smalare än gränsen. */
  andel: number;
  /** Den smalaste linjen i mm. */
  smalastMm: number;
  /** Detaljer som försvann i förenklingen och som hade synts på det färdiga trycket. */
  borta: number;
};

/** En linje får vara så här mycket smalare än gränsen innan den räknas: skillnaden syns inte i tråden. */
const TOLERANS = 0.85;
/** Linjer som är minst så här stor del av gränsen görs bredare; smalare tas bort. */
const GAR_ATT_BREDDA = 0.6;
/** Så olika färger behöver vara för att en borttagen linje ska synas som borttagen. */
const SYNS_DE = 12;
/** En borttagen detalj räknas när den är minst så här stor, och minst en så här stor del av motivet: ett ryggtryck ses på håll. */
const SYNS_MM2 = 0.5;
const SYNS_DEL = 1 / 15000;

/**
 * Det i motivet som är smalare än `minMm`: varje färgyta öppnas med en rund pensel av den bredden, och det som inte
 * penseln når är för smalt. Hörn och spetsar räknas inte, bara streck som är minst dubbelt så långa som gränsen.
 *
 * `forenkla` gör motivet möjligt att tillverka: linjer strax under gränsen görs så breda som krävs, smalare linjer och
 * lösa fläckar får färgen runt omkring.
 */
export function smalaLinjer(nat: Rutnat, minMm: number, forenkla: boolean): Smalt {
  const { w, h, falt, pxPerMm } = nat;
  const helRadie = (minMm * pxPerMm) / 2;
  const radie = helRadie * TOLERANS;
  let yta = 0;
  for (const f of falt) if (f !== TOM) yta++;
  // Under en och en halv punkt går bredden inte att mäta i den här upplösningen.
  if (radie < 0.75 || !yta) return { andel: 0, smalastMm: 0, borta: 0 };
  const inre = avstand(nat, null);
  const karna = new Uint8Array(w * h);
  // Avståndet räknas till grannens mitt, en halv punkt längre än till kanten.
  const krav = (radie + 0.5) * RAKT;
  for (let p = 0; p < karna.length; p++) if (falt[p] !== TOM && inre[p] >= krav - 0.5) karna[p] = 1;
  const till = avstand(nat, karna);
  const smal = (p: number) => falt[p] !== TOM && till[p] > (radie + 0.75) * RAKT;
  const sedd = new Uint8Array(w * h);
  const bort: { del: number[]; ny: number }[] = [];
  const bredda: { del: number[]; farg: number }[] = [];
  // Linjens bredd mäts i dess mitt: där avståndet till kanten är störst bland grannarna.
  const mitt = (p: number) => [1, w, w + 1, w - 1].every((d) => (falt[p - d] !== falt[p] || inre[p - d] <= inre[p]) && (falt[p + d] !== falt[p] || inre[p + d] <= inre[p]));
  const bredd = (p: number) => Math.max(1, (2 * inre[p]) / RAKT - 1);
  let [smalYta, smalast] = [0, Infinity];
  // En borttagen linje intill en nästan likadan färg syns inte; de andra räknas som förlorade detaljer.
  const borttaget = new Uint8Array(w * h);
  const byt = (p: number, ny: number) => {
    if (falt[p] !== ny && syns(falt[p], ny)) borttaget[p] = 1;
    falt[p] = ny;
  };
  const skillnader = new Map<number, boolean>();
  const syns = (a: number, b: number) => {
    if (a === TOM || b === TOM) return true;
    const nyckel = a * 256 + b;
    if (!skillnader.has(nyckel)) skillnader.set(nyckel, skillnad(nat.farger[a], nat.farger[b]) >= SYNS_DE);
    return skillnader.get(nyckel)!;
  };
  for (let s = 0; s < falt.length; s++) {
    if (sedd[s] || !smal(s)) continue;
    const { del, granne } = ytan(nat, s, sedd, smal);
    if (del.length < 4 * radie * radie) continue;
    smalYta += del.length;
    const mitten = del.filter(mitt);
    smalast = Math.min(smalast, mitten.reduce((x, p) => x + bredd(p), 0) / (mitten.length || 1) / pxPerMm);
    if (!forenkla) continue;
    // Hela linjen behandlas lika: är det mesta av den nästan bred nog breddas den, annars tas den bort.
    const nastan = mitten.filter((p) => bredd(p) >= GAR_ATT_BREDDA * 2 * helRadie).length;
    if (nastan * 2 >= mitten.length) bredda.push({ del: mitten, farg: falt[s] });
    else bort.push({ del, ny: granne });
  }
  if (forenkla) {
    for (const { del, ny } of bort) for (const p of del) byt(p, ny);
    const pensel: number[] = [];
    const R = Math.ceil(helRadie);
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= helRadie * helRadie) pensel.push(y * w + x);
    for (const { del, farg } of bredda)
      for (const p of del)
        for (const d of pensel) {
          const [q, x] = [p + d, (p + d) % w];
          if (q >= w && q < falt.length - w && x > 0 && x < w - 1) falt[q] = farg;
        }
    // Lösa fläckar, t.ex. resterna av en linje: mindre än ett kort streck i teknikens minsta bredd.
    const minst = 1.6 * (2 * helRadie) ** 2;
    const last = new Uint8Array(w * h);
    for (let s = 0; s < falt.length; s++) {
      if (last[s] || falt[s] === TOM) continue;
      const { del, granne } = ytan(nat, s, last, () => true);
      if (del.length < minst) for (const p of del) byt(p, granne);
    }
  }
  const synlig = Math.max(SYNS_MM2 * pxPerMm ** 2, SYNS_DEL * w * h);
  let borta = 0;
  for (let s = 0; s < borttaget.length; s++) {
    if (!borttaget[s]) continue;
    const stack = [s];
    let n = 0;
    borttaget[s] = 0;
    while (stack.length) {
      const p = stack.pop()!;
      n++;
      for (const q of [p - 1, p + 1, p - w, p + w, p - w - 1, p - w + 1, p + w - 1, p + w + 1])
        if (borttaget[q]) {
          borttaget[q] = 0;
          stack.push(q);
        }
    }
    if (n >= synlig) borta++;
  }
  return { andel: smalYta / yta, smalastMm: Number.isFinite(smalast) ? Math.round(smalast * 10) / 10 : 0, borta };
}

/** Den sammanhängande ytan i samma färg från punkten `s`, och färgen som omger den mest. */
function ytan({ w, falt }: Rutnat, s: number, sedd: Uint8Array, med: (p: number) => boolean): { del: number[]; granne: number } {
  const del: number[] = [];
  const stack = [s];
  sedd[s] = 1;
  const grannar = new Map<number, number>();
  while (stack.length) {
    const p = stack.pop()!;
    del.push(p);
    for (const q of [p - 1, p + 1, p - w, p + w]) {
      if (falt[q] !== falt[s]) grannar.set(falt[q], (grannar.get(falt[q]) ?? 0) + 1);
      else if (!sedd[q] && med(q)) {
        sedd[q] = 1;
        stack.push(q);
      }
    }
  }
  return { del, granne: [...grannar].sort((a, b) => b[1] - a[1])[0]?.[0] ?? TOM };
}

// ── Vektor ──────────────────────────────────────────────────────────────────

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** En mask (255 = med) som en bana, med koordinaterna i mm och flyttad `dx`, `dy` mm. */
export async function spara(mask: Buffer, w: number, h: number, pxPerMm: number, dx: number, dy: number): Promise<string> {
  const png = await sharp(mask, { raw: { width: w, height: h, channels: 1 } }).negate().png().toBuffer();
  const tag = await new Promise<string>((klar, fel) => {
    const p = new Potrace({ turdSize: 4, optTolerance: 0.3, threshold: 128, blackOnWhite: true });
    p.loadImage(png, (e: Error | null) => (e ? fel(e) : klar(p.getPathTag("#000000"))));
  });
  const d = / d="([^"]*)"/.exec(tag)?.[1] ?? "";
  let led = 0;
  return d.replace(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g, (t) => {
    if (/[A-Za-z]/.test(t)) {
      led = 0;
      return t;
    }
    return String(r3(Number(t) / pxPerMm + (led++ % 2 ? dy : dx)));
  });
}

/** Så långt går en färg in under nästa, så att det inte blir glipor mellan dem. */
const OVERLAPP_MM = 0.15;

/** Färgytorna som banor i mm, de största underst. Varje färg går en aning in under dem som ligger ovanpå. */
export async function banor(nat: Rutnat, dx: number, dy: number): Promise<{ hex: string; d: string; yta: number }[]> {
  const { w, h, falt, farger, pxPerMm } = nat;
  const antal = farger.map(() => 0);
  for (const f of falt) if (f !== TOM) antal[f]++;
  const ordning = farger.map((_, i) => i).filter((i) => antal[i] > 0).sort((a, b) => antal[b] - antal[a]);
  const plats = farger.map((_, i) => ordning.indexOf(i));
  const steg = Math.max(1, Math.round(OVERLAPP_MM * pxPerMm));
  const ut: { hex: string; d: string; yta: number }[] = [];
  for (const i of ordning) {
    const mask = Buffer.alloc(w * h);
    let front: number[] = [];
    for (let p = 0; p < falt.length; p++)
      if (falt[p] === i) {
        mask[p] = 255;
        front.push(p);
      }
    for (let s = 0; s < steg; s++) {
      const nasta: number[] = [];
      for (const p of front)
        for (const q of [p - 1, p + 1, p - w, p + w])
          if (!mask[q] && falt[q] !== undefined && falt[q] !== TOM && plats[falt[q]] > plats[i]) {
            mask[q] = 255;
            nasta.push(q);
          }
      front = nasta;
    }
    const d = await spara(mask, w, h, pxPerMm, dx - KANT / pxPerMm, dy - KANT / pxPerMm);
    if (d) ut.push({ hex: farger[i], d, yta: antal[i] / (pxPerMm * pxPerMm) });
  }
  return ut;
}

/** Avståndet i punkter från varje punkt till närmaste punkt där `fran` är 1 (Felzenszwalb och Huttenlocher), i kvadrat. */
function avstandTill(fran: Uint8Array, w: number, h: number): Float64Array {
  const INF = 1e12;
  const d = new Float64Array(w * h);
  for (let p = 0; p < d.length; p++) d[p] = fran[p] ? 0 : INF;
  const n = Math.max(w, h);
  const [f, v, z] = [new Float64Array(n), new Int32Array(n), new Float64Array(n + 1)];
  const rad = (start: number, steg: number, langd: number) => {
    for (let q = 0; q < langd; q++) f[q] = d[start + q * steg];
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < langd; q++) {
      let s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < langd; q++) {
      while (z[k + 1] < q) k++;
      d[start + q * steg] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) rad(x, w, h);
  for (let y = 0; y < h; y++) rad(y * w, 1, w);
  return d;
}

/** Konturen räknas i högst så här många punkter på motivets längsta sida: formen är mjuk och behöver inte fler. */
const KONTUR_PX = 300;
const FORSTORAD = 3;

/**
 * Motivets kontur utvidgad med `mm`, ifylld och utan smala vikar: formen på ett emblem som följer motivet. Ges som mask
 * i ett eget, grövre rutnät; `kant` är hur många mm som lagts till runt om.
 */
export async function kontur(nat: Rutnat, mm: number): Promise<{ mask: Buffer; w: number; h: number; pxPerMm: number; kant: number }> {
  const steg = Math.max(1, Math.ceil(Math.max(nat.w, nat.h) / KONTUR_PX));
  const pxPerMm = nat.pxPerMm / steg;
  const [nw, nh] = [Math.ceil(nat.w / steg), Math.ceil(nat.h / steg)];
  // Så djupa vikar fylls, så att formen går att skära och kanta.
  const vik = 1.2 * Math.min(nw, nh);
  const [ut, px] = [mm * pxPerMm, Math.ceil(mm * pxPerMm + vik) + 2];
  const [w, h] = [nw + 2 * px, nh + 2 * px];
  const fran = new Uint8Array(w * h);
  for (let y = 0; y < nat.h; y++) for (let x = 0; x < nat.w; x++) if (nat.falt[y * nat.w + x] !== TOM) fran[(Math.floor(y / steg) + px) * w + Math.floor(x / steg) + px] = 1;
  // Först utvidgat längre än formen ska vara, sedan tillbaka: vikarna mellan bokstäverna fylls och hörnen blir runda.
  const stor = avstandTill(fran, w, h);
  const ute = new Uint8Array(w * h);
  const stack: number[] = [];
  const kanten = (p: number) => {
    if (!ute[p] && stor[p] > (ut + vik) ** 2) {
      ute[p] = 1;
      stack.push(p);
    }
  };
  for (let x = 0; x < w; x++) [x, (h - 1) * w + x].forEach(kanten);
  for (let y = 0; y < h; y++) [y * w, y * w + w - 1].forEach(kanten);
  // Bara det som hänger ihop med bildens kant är utanför: hål fylls.
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % w;
    if (x > 0) kanten(p - 1);
    if (x < w - 1) kanten(p + 1);
    if (p >= w) kanten(p - w);
    if (p < w * h - w) kanten(p + w);
  }
  const tillbaka = avstandTill(ute, w, h);
  const mask = Buffer.alloc(w * h);
  for (let p = 0; p < mask.length; p++) mask[p] = tillbaka[p] > vik * vik ? 255 : 0;
  // Mjuka kurvor: masken jämnas ut och förstoras innan den spåras.
  const jamn = await sharp(mask, { raw: { width: w, height: h, channels: 1 } })
    .blur(Math.max(1, Math.min(nw, nh) * 0.08))
    .resize({ width: w * FORSTORAD, height: h * FORSTORAD, kernel: "cubic" })
    .threshold(128)
    .toColourspace("b-w")
    .raw()
    .toBuffer();
  return { mask: jamn, w: w * FORSTORAD, h: h * FORSTORAD, pxPerMm: pxPerMm * FORSTORAD, kant: px / pxPerMm + KANT / nat.pxPerMm };
}
