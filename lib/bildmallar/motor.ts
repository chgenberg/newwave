import sharp, { type Sharp } from "sharp";
import { printFit, printOnPhoto, projector, type Quad, type Rgba, type Surface, surface, type SurfaceInput } from "@/lib/newwave/printSurface";
import type { MotivDel } from "./motivdel";

/**
 * Bildmallarna (New Waves krav 16): professionella produktbilder ur riktiga foton, utan generativ AI. En mall är ett
 * foto med en eller flera ytor där klubbens motiv läggs – tryck, brodyr eller stickat – med samma motor som
 * produktbilderna i dag (lib/newwave/printSurface.ts: perspektiv, runda ytor, tygets veck, fotots ljus och skuggor).
 * Det här lägger till det som saknades: hela fotot i sitt eget format och sin upplösning, flera ytor och produkter i
 * samma bild, masker för det som ligger ovanpå trycket (en arm, ett snöre), en klippyta, brodyr med trådstruktur,
 * relief och skugga, och formaten för webbshop, sociala medier, affisch, nyhetsbrev och säljpresentation.
 *
 * Koordinaterna i en mall är andelar av fotot: x av bredden, y av höjden.
 */

export type Pt = [number, number];
export const METODER = ["tryck", "brodyr", "stick"] as const;
export type Metod = (typeof METODER)[number];

export type Yta = {
  id: string;
  etikett: string;
  /** Var motivet sitter: fyra hörn (plant, i perspektiv), eller en yta i 3D (mitt, storlek, lutning, böjning, rund). */
  yta: { quad: [Pt, Pt, Pt, Pt]; fill?: number; aspect?: number } | { cx: number; cy: number; w: number; h: number; rx?: number; ry?: number; rz?: number; bend?: number; top?: boolean; round?: { r: number; e: number }; avstand?: number };
  /** Det som ligger ovanpå motivet (en arm, ett snöre, en annan produkt): motivet syns inte där. */
  mask?: Pt[][];
  /** Motivet syns bara innanför den här ytan (t.ex. kepsens panel), när den finns. */
  klipp?: Pt[];
  metod: Metod;
  /** Mörk produkt: motivet tar fotots ljus och skuggor; ljus: motivet trycks som multiply så att tyget syns igenom. */
  mork: boolean;
  /** Mjukt material: motivet följer vecken. */
  mjuk: boolean;
  /** Vad som läggs här: klubbens wordmark eller märke. En stickad yta får klubbens godkända halsduk. */
  motiv: "wordmark" | "marke";
  /** Ytan hör till en av bolagets egna produkter (lib/egna): motivet blir det som tillverkas i produktens teknik. */
  egen?: { bas: string; yta: string; farg: string };
  /**
   * Motivet ritas som det trycks på just det här plagget: märket utan sin botten och wordmarket i färger som syns.
   * Saknas på en mall från innan: då läggs bilderna som de är.
   */
  fritt?: boolean;
  /** Ett sammansatt motiv (./motivdel.ts) i stället för ett enda. Saknas: `motiv` fyller ytan, som förut. */
  delar?: MotivDel[];
  /** Plaggets färg vid ytan, när den är känd (importen, gruppen). Saknas: den mäts i fotot. */
  plagg?: string;
  /** Ytans verkliga bredd i centimeter, när den är känd: då får broderiet sin riktiga trådtjocklek i en närbild. */
  cm?: number;
  /**
   * Produkten i en gruppbild som ytan sitter på: numret, och den kvadrat i bilden (andelar av bredd och höjd) som var
   * produktens eget foto. Motivet ritas i den kvadraten, så att det blir som på produktens egen bild.
   */
  lager?: { nr: number; x: number; y: number; s: number };
};

/** Fotot som RGBA. */
async function rgba(bild: Buffer, w?: number, h?: number): Promise<Rgba> {
  const img = sharp(bild).ensureAlpha();
  const r = await (w && h ? img.resize(w, h, { fit: "fill" }) : img).raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(r.data.buffer, r.data.byteOffset, r.data.length), width: r.info.width, height: r.info.height };
}

/** Polygonen fylld i en mask (jämn–udda-regeln), i pixlar på en kvadrat som är `S` stor. */
function fyll(mask: Uint8Array, S: number, pts: Pt[]) {
  if (pts.length < 3) return;
  const ys = pts.map((p) => p[1]);
  const [y0, y1] = [Math.max(0, Math.floor(Math.min(...ys))), Math.min(S - 1, Math.ceil(Math.max(...ys)))];
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const yc = y + 0.5;
    xs.length = 0;
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
      if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const [xa, xb] = [Math.max(0, Math.ceil(xs[k] - 0.5)), Math.min(S - 1, Math.floor(xs[k + 1] - 0.5))];
      for (let x = xa; x <= xb; x++) mask[y * S + x] = 1;
    }
  }
}

/** Ett broderis tråd: 0,42 millimeter mellan raderna och stygn på fyra millimeter, som i en vanlig fyllning. */
const TRAD_CM = 0.042;
const STYGN_CM = 0.4;
/** Så många bildpunkter i lagret (dubbla fotot) måste en tråd vara för att ritas var för sig. */
const MINST_TRAD = 3.4;
/** Ett tal mellan 0 och 1 som alltid är detsamma för tråden. */
const slump = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * Trådarna en och en, i sin riktiga tjocklek: raderna ligger tätt i en riktning, varje stygn är förskjutet mot raden
 * bredvid, tråden är ljusast på mitten och mörkare där nålen går ner. Svarar med ljuset i punkten.
 */
function tradar(pxPerCm: number) {
  const [trad, stygn] = [pxPerCm * TRAD_CM, pxPerCm * STYGN_CM];
  const [ca, sa] = [Math.cos(1.02), Math.sin(1.02)];
  return (x: number, y: number) => {
    const [langs, tvars] = [x * ca + y * sa, -x * sa + y * ca];
    const rad = Math.floor(tvars / trad);
    const t = tvars / trad - rad;
    const s = langs / stygn + (((rad % 3) + 3) % 3) / 3 + slump(rad) * 0.08;
    const vid = Math.min(s - Math.floor(s), Math.ceil(s) - s) * (stygn / trad);
    return (0.5 + 0.45 * Math.sin(Math.PI * t) ** 0.55) * (0.9 + 0.12 * slump(rad + 0.5)) * (vid < 0.7 ? 0.72 + 0.4 * vid : 1);
  };
}

/**
 * Brodyr: motivet får trådstruktur (diagonala stygn), relief mot ljuset uppifrån vänster och en mjuk skugga mot tyget.
 * Lagret blir större än motivet med en marginal för skuggan; `marginal` är andelen per sida. Är ytans verkliga mått
 * känt och fotot stort nog ritas trådarna i sin riktiga tjocklek (`pxPerCm` i lagret), annars som en rytm över motivet.
 */
async function brodera(motiv: Rgba, pxPerCm?: number): Promise<{ lager: Rgba; marginal: number }> {
  const { width: w, height: h, data } = motiv;
  const m = Math.round(Math.max(w, h) * 0.04);
  const [W, H] = [w + 2 * m, h + 2 * m];
  const alfa = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) alfa[(y + m) * W + x + m] = data[(y * w + x) * 4 + 3] / 255;
  // Reliefen: alfakanalens lutning mot ljuset, mjukad.
  const mjuk = await sharp(Buffer.from(alfa.map((a) => a * 255)), { raw: { width: W, height: H, channels: 1 } })
    .blur(Math.max(0.6, m / 6))
    .extractChannel(0)
    .raw()
    .toBuffer();
  const skugga = await sharp(Buffer.from(alfa.map((a) => a * 255)), { raw: { width: W, height: H, channels: 1 } })
    .blur(Math.max(1, m / 2.5))
    .extractChannel(0)
    .raw()
    .toBuffer();
  const ut = new Uint8ClampedArray(W * H * 4);
  const steg = Math.max(4, Math.round(Math.max(w, h) / 90));
  const trad = pxPerCm && pxPerCm * TRAD_CM >= MINST_TRAD ? tradar(pxPerCm) : null;
  // Fårorna mellan färgfälten: där motivets ljushet skiftar sjunker tråden ner.
  const ljushet = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) ljushet[i] = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
  const fara = (x: number, y: number) => {
    if (x <= 0 || y <= 0 || x >= w - 1 || y >= h - 1) return 0;
    const i = y * w + x;
    return Math.min(1, (Math.abs(ljushet[i + 1] - ljushet[i - 1]) + Math.abs(ljushet[i + w] - ljushet[i - w])) * 1.6);
  };
  const skuggDx = Math.round(m * 0.35);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const a = alfa[i];
      if (a > 0.02) {
        const [ox, oy] = [x - m, y - m];
        const k = (oy * w + ox) * 4;
        // Stygnen: diagonala trådar, ljusare och mörkare i en rytm.
        const stygn = (trad ? trad(ox, oy) : 0.86 + 0.24 * Math.abs(Math.sin(((ox + oy) / steg) * Math.PI))) * (1 - 0.35 * fara(ox, oy));
        // Ljuset uppifrån vänster: kanten mot ljuset ljusare, den motsatta mörkare.
        const gx = (mjuk[Math.min(W * H - 1, i + 1)] - mjuk[Math.max(0, i - 1)]) / 255;
        const gy = (mjuk[Math.min(W * H - 1, i + W)] - mjuk[Math.max(0, i - W)]) / 255;
        const relief = 1 + (-gx - gy) * 1.6;
        const ljus = Math.max(0.6, Math.min(1.35, stygn * relief));
        ut[i * 4] = data[k] * ljus;
        ut[i * 4 + 1] = data[k + 1] * ljus;
        ut[i * 4 + 2] = data[k + 2] * ljus;
        ut[i * 4 + 3] = 255 * a;
      } else {
        // Skuggan under brodyren, lite nedåt höger.
        const sx = Math.max(0, Math.min(W - 1, x - skuggDx));
        const sy = Math.max(0, Math.min(H - 1, y - skuggDx));
        const s = skugga[sy * W + sx] / 255;
        if (s > 0.01) ut[i * 4 + 3] = 255 * s * 0.4;
      }
    }
  return { lager: { data: ut, width: W, height: H }, marginal: m / Math.max(w, h) };
}

/** En yta i mallens koordinater (andelar av bredd och höjd) som en yta på den kvadrat motorn ritar på. */
function tillKvadrat(y: Yta["yta"], W: number, H: number, k: { x: number; y: number; s: number }): SurfaceInput {
  const pt = (p: Pt): [number, number] => [(p[0] * W - k.x) / k.s, (p[1] * H - k.y) / k.s];
  if ("quad" in y) return { quad: y.quad.map(pt) as Quad, fill: y.fill, aspect: y.aspect };
  const [cx, cy] = pt([y.cx, y.cy]);
  return { cx, cy, w: (y.w * W) / k.s, h: (y.h * H) / k.s, rx: y.rx ?? 0, ry: y.ry ?? 0, rz: y.rz ?? 0, bend: y.bend ?? 0, top: y.top ?? false, ...(y.round ? { round: { r: (y.round.r * W) / k.s, e: y.round.e } } : {}), ...(y.avstand ? { avstand: y.avstand } : {}) };
}

/**
 * Den del av motivet som syns när ytan går utanför bilden, som i en detaljbild: motivet ritas då i bildens upplösning
 * i stället för i hela ytans, som kan vara många gånger större. Null när ytan inte är plan eller ryms i bilden.
 */
async function synligDel(s: Surface, fil: Buffer, ratio: number, D: number): Promise<{ yta: Surface; fil: Buffer; ratio: number } | null> {
  if (!s.quad || s.quad.every(([x, y]) => x > -0.05 && x < 1.05 && y > -0.05 && y < 1.05)) return null;
  const [P, fit] = [projector({ ...s, fill: 1 }), printFit(s, ratio, D)];
  // Motivets ruta i ytans enhetskvadrat.
  const [bw, bh] = [(fit.w / (s.w * D)) * s.fill, (fit.h / (s.h * D)) * s.fill];
  const [x0, y0] = [0.5 - bw / 2, 0.5 - bh / 2];
  const N = 48;
  let [u0, v0, u1, v1] = [1, 1, 0, 0];
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      const p = P(x0 + (i / N) * bw, y0 + (j / N) * bh);
      if (p.x < -0.04 || p.x > 1.04 || p.y < -0.04 || p.y > 1.04) continue;
      [u0, v0, u1, v1] = [Math.min(u0, i / N), Math.min(v0, j / N), Math.max(u1, i / N), Math.max(v1, j / N)];
    }
  if (u1 <= u0 || v1 <= v0) return null;
  const luft = 1.5 / N;
  [u0, v0, u1, v1] = [Math.max(0, u0 - luft), Math.max(0, v0 - luft), Math.min(1, u1 + luft), Math.min(1, v1 + luft)];
  const m = await sharp(fil).metadata();
  const [w, h] = [m.width || 1, m.height || 1];
  const [l, t] = [Math.floor(u0 * w), Math.floor(v0 * h)];
  const [b, hh] = [Math.max(1, Math.min(w - l, Math.ceil((u1 - u0) * w))), Math.max(1, Math.min(h - t, Math.ceil((v1 - v0) * h)))];
  const horn = [[l, t], [l + b, t], [l + b, t + hh], [l, t + hh]].map(([x, y]) => P(x0 + (x / w) * bw, y0 + (y / h) * bh)).map((p): [number, number] => [p.x, p.y]) as Quad;
  return { yta: surface({ quad: horn, aspect: b / hh }), fil: await sharp(fil).extract({ left: l, top: t, width: b, height: hh }).png().toBuffer(), ratio: b / hh };
}

/** Kvadraten med hörnet i `x`, `y` ur bilden; utanför kanten fortsätter bildens egen kant. */
function utsnitt(b: Rgba, x: number, y: number, s: number): Rgba {
  const ut = new Uint8ClampedArray(s * s * 4);
  for (let j = 0; j < s; j++) {
    const v = Math.max(0, Math.min(b.height - 1, y + j)) * b.width;
    for (let i = 0; i < s; i++) {
      const k = (v + Math.max(0, Math.min(b.width - 1, x + i))) * 4;
      const o = (j * s + i) * 4;
      ut[o] = b.data[k];
      ut[o + 1] = b.data[k + 1];
      ut[o + 2] = b.data[k + 2];
      ut[o + 3] = 255;
    }
  }
  return { data: ut, width: s, height: s };
}

/**
 * Bilderna är till för visning och aldrig underlag för tryck (krav 16.10). Det står i varje bildfil, för den som får
 * den utan sitt namn: i EXIF utan å, ä och ö, som fältet inte klarar, och i XMP som vanlig text.
 */
export const VISNING = "Produktvisualisering – inte underlag för tryck eller produktion.";
export const somVisning = (bild: Sharp): Sharp =>
  bild
    .withExif({ IFD0: { ImageDescription: "Produktvisualisering, ej tryckunderlag / Product visualisation, not for print", Software: "Next Wave" } })
    .withXmp(`<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:description><rdf:Alt><rdf:li xml:lang="x-default">${VISNING}</rdf:li></rdf:Alt></dc:description></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`);

/** Största sidan motorn ritar på; större foton skalas ner (och formaten skalas upp med lanczos om de behöver). */
const MAX_SIDA = 3200;

/** En ytas proportion på fotot, bredd genom höjd: duken för ett sammansatt motiv. */
export function ytansKvot(y: Yta["yta"], W: number, H: number): number {
  const s = surface(tillKvadrat(y, W, H, { x: 0, y: 0, s: Math.max(W, H) }));
  return Math.max(0.05, Math.min(20, s.w / s.h));
}

/**
 * Mallens foto med motiven på sina ytor, som PNG i fotots format. `motiv` är en PNG per yta (med genomskinlig botten);
 * en yta utan motiv lämnas orörd. `minSida`: ett mindre foto förstoras först, så att motivet blir skarpt också på en
 * affisch. `maxSida`: en snabb, liten förhandsbild. `tack`: det som ligger framför ytans produkt i en gruppbild, som en
 * bild i fotots format: rött är hur täckt produkten är (255 = motivet syns inte), grönt är ljuset som är kvar under
 * skuggorna som faller på den (255 = ingen skugga). `utsnitt`: fotot är en detalj och ytorna går utanför det.
 */
export async function rendera(foto: Buffer, ytor: Yta[], motiv: Record<string, Buffer | null | undefined>, o: { minSida?: number; maxSida?: number; utsnitt?: boolean; tack?: Record<string, Buffer | null | undefined> } = {}): Promise<{ png: Buffer; bredd: number; hojd: number }> {
  const meta = await sharp(foto).metadata();
  const lang = Math.max(meta.width || 1, meta.height || 1);
  const skala = Math.min(1, MAX_SIDA / lang, (o.maxSida ?? Infinity) / lang) * (o.minSida && lang < o.minSida && !o.maxSida ? o.minSida / lang : 1);
  const [W, H] = [Math.round((meta.width || 1) * skala), Math.round((meta.height || 1) * skala)];
  const S = Math.max(W, H);
  // Fotot mitt på en kvadrat, som motorn ritar på; kanten fylls med fotots egen kant (syns aldrig, beskärs bort).
  const kvadrat = await sharp(foto)
    .resize(W, H)
    .extend({ top: Math.floor((S - H) / 2), bottom: Math.ceil((S - H) / 2), left: Math.floor((S - W) / 2), right: Math.ceil((S - W) / 2), extendWith: "copy" })
    .ensureAlpha()
    .raw()
    .toBuffer();
  let bild: Rgba = { data: new Uint8ClampedArray(kvadrat.buffer, kvadrat.byteOffset, kvadrat.length), width: S, height: S };
  const [ox, oy] = [(S - W) / 2, (S - H) / 2];

  for (const y of ytor) {
    let fil = motiv[y.id];
    if (!fil) continue;
    // Hela bilden, eller i en gruppbild kvadraten som var produktens eget foto.
    const del = y.lager && { x: Math.round(ox + y.lager.x * W), y: Math.round(oy + y.lager.y * H), s: Math.max(8, Math.round(y.lager.s * W)) };
    const [grund, D] = del ? [utsnitt(bild, del.x, del.y, del.s), del.s] : [bild, S];
    const [dx, dy] = del ? [del.x, del.y] : [0, 0];
    const iPx = (p: Pt): Pt => [ox + p[0] * W - dx, oy + p[1] * H - dy];
    let s = surface(tillKvadrat(y.yta, W, H, { x: dx - ox, y: dy - oy, s: D }));
    const tack = o.tack?.[y.id] ? await sharp(o.tack[y.id]!).resize(W, H, { fit: "fill" }).removeAlpha().raw().toBuffer() : null;
    /** Bildpunktens plats i fotot, eller -1 utanför det. */
    const iFoto = (i: number, j: number) => {
      const [u, v] = [dx + i - Math.floor(ox), dy + j - Math.floor(oy)];
      return u < 0 || v < 0 || u >= W || v >= H ? -1 : v * W + u;
    };
    // Skuggan från det som står framför tas bort före tryckningen och läggs på efteråt: då faller den på trycket med.
    if (tack)
      for (let j = 0; j < D; j++)
        for (let i = 0; i < D; i++) {
          const p = iFoto(i, j);
          const l = p < 0 ? 255 : tack[p * 3 + 1];
          if (l < 254 && l > 40) for (let c = 0; c < 3; c++) grund.data[(j * D + i) * 4 + c] = (grund.data[(j * D + i) * 4 + c] * 255) / l;
        }
    const mm = await sharp(fil).metadata();
    let ratio = (mm.width || 1) / (mm.height || 1);
    /** Ytans bredd i bildpunkter, till trådarnas tjocklek: den ändras inte av att bara en del av motivet syns. */
    const ytbredd = (s.w / s.fill) * D;
    const synlig = o.utsnitt ? await synligDel(s, fil, ratio, D) : null;
    if (synlig) ({ yta: s, fil, ratio } = synlig);
    const fit = printFit(s, ratio, D);
    // Dubbla upplösningen; på en böjd yta som går långt utanför bilden så mycket som ryms i minnet.
    const tathet = Math.max(1.15, Math.min(2, 9000 / Math.max(fit.w, fit.h)));
    let lager = await rgba(fil, Math.max(2, Math.round(fit.w * tathet)), Math.max(2, Math.round(fit.h * tathet)));
    let yta = s;
    if (y.metod === "brodyr") {
      const b = await brodera(lager, y.cm ? lager.width / (y.cm * (fit.w / ytbredd)) : undefined);
      lager = b.lager;
      // Ytan växer med skuggans marginal, så att motivet behåller sin storlek.
      yta = { ...s, w: s.w * (1 + 2 * b.marginal), h: s.h * (1 + 2 * b.marginal), ...(s.quad ? { fill: s.fill * (1 + 2 * b.marginal) } : {}), solid: true };
    }
    const ritad = printOnPhoto(yta, grund, lager, { dark: y.metod === "brodyr" || y.metod === "stick" || y.mork, soft: y.mjuk && y.metod !== "brodyr" });
    // Masken och klippytan: där motivet inte ska synas står fotot som det var.
    if (y.mask?.length || y.klipp?.length) {
      const behall = new Uint8Array(D * D);
      for (const poly of y.mask ?? []) fyll(behall, D, poly.map(iPx));
      if (y.klipp?.length) {
        const inne = new Uint8Array(D * D);
        fyll(inne, D, y.klipp.map(iPx));
        for (let i = 0; i < behall.length; i++) if (!inne[i]) behall[i] = 1;
      }
      for (let i = 0; i < behall.length; i++) if (behall[i]) for (let c = 0; c < 4; c++) ritad[i * 4 + c] = grund.data[i * 4 + c];
    }
    if (!del) {
      bild = { data: ritad, width: S, height: S };
      continue;
    }
    const ny = bild.data as Uint8ClampedArray;
    for (let j = 0; j < D; j++)
      for (let i = 0; i < D; i++) {
        const p = iFoto(i, j);
        const k = (j * D + i) * 4;
        // Bara där trycket syns: allt annat i bilden är exakt som det var.
        if (p < 0 || (ritad[k] === grund.data[k] && ritad[k + 1] === grund.data[k + 1] && ritad[k + 2] === grund.data[k + 2])) continue;
        const [a, l] = tack ? [tack[p * 3] / 255, tack[p * 3 + 1] / 255] : [0, 1];
        if (a > 0.996) continue;
        const m = ((dy + j) * S + dx + i) * 4;
        for (let c = 0; c < 3; c++) ny[m + c] = ritad[k + c] * l * (1 - a) + ny[m + c] * a;
      }
  }
  const png = await somVisning(sharp(Buffer.from(bild.data.buffer, bild.data.byteOffset, bild.data.length), { raw: { width: S, height: S, channels: 4 } }).extract({ left: Math.floor(ox), top: Math.floor(oy), width: W, height: H }))
    .png()
    .toBuffer();
  return { png, bredd: W, hojd: H };
}

// ── Formaten ────────────────────────────────────────────────────────────────

export const FORMAT = {
  webbshop: { namn: "Webbshop", bredd: 2048, hojd: 2048 },
  inlagg: { namn: "Inlägg 4:5", bredd: 2160, hojd: 2700 },
  kvadrat: { namn: "Inlägg 1:1", bredd: 2160, hojd: 2160 },
  story: { namn: "Story", bredd: 2160, hojd: 3840 },
  affisch: { namn: "Affisch A4", bredd: 2480, hojd: 3508 },
  nyhetsbrev: { namn: "Nyhetsbrev", bredd: 1200, hojd: 800 },
  presentation: { namn: "Säljpresentation 16:9", bredd: 3840, hojd: 2160 },
} as const;
export type FormatId = keyof typeof FORMAT;
export const FORMATEN = Object.keys(FORMAT) as FormatId[];
export const isFormat = (v: unknown): v is FormatId => typeof v === "string" && v in FORMAT;

type Utsnitt = { x0: number; y0: number; x1: number; y1: number };

/** Fotots bakgrund: medelvärdet av hörnen (studiofoton har en jämn botten). */
async function bakgrund(png: Buffer): Promise<{ r: number; g: number; b: number }> {
  const { data, info } = await sharp(png).resize(16, 16, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const hornen = [0, info.width - 1, (info.height - 1) * info.width, info.height * info.width - 1];
  const s = hornen.reduce((a, i) => [a[0] + data[i * 3], a[1] + data[i * 3 + 1], a[2] + data[i * 3 + 2]], [0, 0, 0]);
  return { r: Math.round(s[0] / 4), g: Math.round(s[1] / 4), b: Math.round(s[2] / 4) };
}

/**
 * Bilden i ett format. `hel`: produkten får aldrig beskäras (studio, galge, vikt, detalj, grupp) – den ryms på fotots
 * egen bakgrund. Annars fylls formatet och beskärs runt `fokus` (person och lifestyle). `kant`: bakgrunden runt en hel
 * bild är fotots egen kant som fortsätter, så att en övergång i en gruppbilds bakgrund inte får en ram. `syns`: det som
 * inte får hamna utanför när bilden beskärs, som motivet. JPEG, utom PNG för `png`.
 */
export async function iFormat(png: Buffer, f: FormatId, o: { hel: boolean; fokus?: { x: number; y: number }; syns?: Utsnitt; kant?: boolean; png?: boolean } = { hel: true }): Promise<Buffer> {
  const { bredd, hojd } = FORMAT[f];
  const meta = await sharp(png).metadata();
  const [W, H] = [meta.width || 1, meta.height || 1];
  let bild: Sharp;
  if (o.hel && o.kant) {
    const inre = await sharp(png).resize(bredd, hojd, { fit: "inside", kernel: "lanczos3" }).removeAlpha().toBuffer({ resolveWithObject: true });
    const [iw, ih] = [inre.info.width, inre.info.height];
    const [left, top] = [(bredd - iw) >> 1, (hojd - ih) >> 1];
    // Kanten fortsätter utåt, utjämnad så att bakgrundens korn inte blir till streck.
    const kant = async (r: { left: number; top: number; width: number; height: number }, till: { left: number; top: number; width: number; height: number }) => {
      if (till.width < 1 || till.height < 1) return [];
      const jamn = await sharp(inre.data).extract(r).resize(till.width === bredd ? 24 : 1, till.width === bredd ? 1 : 24, { fit: "fill", kernel: "cubic" }).png().toBuffer();
      return [{ input: await sharp(jamn).resize(till.width, till.height, { fit: "fill", kernel: "cubic" }).png().toBuffer(), left: till.left, top: till.top }];
    };
    const djup = 12;
    const utanfor = [
      ...(await kant({ left: 0, top: 0, width: iw, height: djup }, { left: 0, top: 0, width: bredd, height: top })),
      ...(await kant({ left: 0, top: ih - djup, width: iw, height: djup }, { left: 0, top: top + ih, width: bredd, height: hojd - top - ih })),
      ...(await kant({ left: 0, top: 0, width: djup, height: ih }, { left: 0, top, width: left, height: ih })),
      ...(await kant({ left: iw - djup, top: 0, width: djup, height: ih }, { left: left + iw, top, width: bredd - left - iw, height: ih })),
    ];
    bild = sharp(await sharp({ create: { width: bredd, height: hojd, channels: 3, background: "#ffffff" } }).composite([...utanfor, { input: inre.data, left, top }]).png().toBuffer());
  } else if (o.hel) {
    const bg = await bakgrund(png);
    // Luft runt produkten: en tiondel av den kortaste sidan.
    const luft = Math.round(Math.min(bredd, hojd) * 0.06);
    const inre = await sharp(png).resize(bredd - 2 * luft, hojd - 2 * luft, { fit: "inside", kernel: "lanczos3" }).toBuffer();
    bild = sharp({ create: { width: bredd, height: hojd, channels: 3, background: bg } }).composite([{ input: inre, gravity: "centre" }]);
  } else {
    const skala = Math.max(bredd / W, hojd / H);
    const [sw, sh] = [Math.ceil(W * skala), Math.ceil(H * skala)];
    const fx = (o.fokus?.x ?? 0.5) * sw;
    const fy = (o.fokus?.y ?? 0.45) * sh;
    // Beskärningen flyttas bara när motivet annars klipps, och bara så långt som behövs.
    const med = (fran: number, langd: number, a: number | undefined, b: number | undefined, luft: number) =>
      a === undefined || b === undefined || b - a > langd ? fran : Math.max(b + luft - langd, Math.min(a - luft, fran));
    const inom = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));
    const [lx, ly] = [bredd * 0.04, hojd * 0.04];
    const left = inom(med(fx - bredd / 2, bredd, o.syns && o.syns.x0 * sw, o.syns && o.syns.x1 * sw, lx), sw - bredd);
    const top = inom(med(fy - hojd / 2, hojd, o.syns && o.syns.y0 * sh, o.syns && o.syns.y1 * sh, ly), sh - hojd);
    const stor = await sharp(png).resize(sw, sh, { kernel: "lanczos3" }).toBuffer();
    bild = sharp(stor).extract({ left, top, width: bredd, height: hojd });
  }
  // En affisch är måttsatt: 300 bildpunkter per tum ger A4.
  bild = somVisning(f === "affisch" ? bild.withMetadata({ density: 300 }) : bild);
  return o.png ? bild.png().toBuffer() : bild.flatten({ background: "#ffffff" }).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer();
}
