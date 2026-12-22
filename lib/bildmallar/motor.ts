import sharp, { type Sharp } from "sharp";
import { printFit, printOnPhoto, type Quad, type Rgba, surface, type SurfaceInput } from "@/lib/newwave/printSurface";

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
  yta: { quad: [Pt, Pt, Pt, Pt]; fill?: number; aspect?: number } | { cx: number; cy: number; w: number; h: number; rx?: number; ry?: number; rz?: number; bend?: number; top?: boolean; round?: { r: number; e: number } };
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

/**
 * Brodyr: motivet får trådstruktur (diagonala stygn), relief mot ljuset uppifrån vänster och en mjuk skugga mot tyget.
 * Lagret blir större än motivet med en marginal för skuggan; `marginal` är andelen per sida.
 */
async function brodera(motiv: Rgba): Promise<{ lager: Rgba; marginal: number }> {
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
        const trad = (0.86 + 0.24 * Math.abs(Math.sin(((ox + oy) / steg) * Math.PI))) * (1 - 0.35 * fara(ox, oy));
        // Ljuset uppifrån vänster: kanten mot ljuset ljusare, den motsatta mörkare.
        const gx = (mjuk[Math.min(W * H - 1, i + 1)] - mjuk[Math.max(0, i - 1)]) / 255;
        const gy = (mjuk[Math.min(W * H - 1, i + W)] - mjuk[Math.max(0, i - W)]) / 255;
        const relief = 1 + (-gx - gy) * 1.6;
        const ljus = Math.max(0.6, Math.min(1.35, trad * relief));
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
function tillKvadrat(y: Yta["yta"], W: number, H: number, S: number): SurfaceInput {
  const [ox, oy] = [(S - W) / 2, (S - H) / 2];
  const pt = (p: Pt): [number, number] => [(ox + p[0] * W) / S, (oy + p[1] * H) / S];
  if ("quad" in y) return { quad: y.quad.map(pt) as Quad, fill: y.fill, aspect: y.aspect };
  const [cx, cy] = pt([y.cx, y.cy]);
  return { cx, cy, w: (y.w * W) / S, h: (y.h * H) / S, rx: y.rx ?? 0, ry: y.ry ?? 0, rz: y.rz ?? 0, bend: y.bend ?? 0, top: y.top ?? false, ...(y.round ? { round: { r: (y.round.r * W) / S, e: y.round.e } } : {}) };
}

/** Största sidan motorn ritar på; större foton skalas ner (och formaten skalas upp med lanczos om de behöver). */
const MAX_SIDA = 3200;

/**
 * Mallens foto med motiven på sina ytor, som PNG i fotots format. `motiv` är en PNG per yta (med genomskinlig botten);
 * en yta utan motiv lämnas orörd.
 */
export async function rendera(foto: Buffer, ytor: Yta[], motiv: Record<string, Buffer | null | undefined>): Promise<{ png: Buffer; bredd: number; hojd: number }> {
  const meta = await sharp(foto).metadata();
  const skala = Math.min(1, MAX_SIDA / Math.max(meta.width || 1, meta.height || 1));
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
  const iPx = (p: Pt): Pt => [ox + p[0] * W, oy + p[1] * H];

  for (const y of ytor) {
    const fil = motiv[y.id];
    if (!fil) continue;
    const s = surface(tillKvadrat(y.yta, W, H, S));
    const mm = await sharp(fil).metadata();
    const ratio = (mm.width || 1) / (mm.height || 1);
    const fit = printFit(s, ratio, S);
    let lager = await rgba(fil, Math.max(2, Math.round(fit.w * 2)), Math.max(2, Math.round(fit.h * 2)));
    let yta = s;
    if (y.metod === "brodyr") {
      const b = await brodera(lager);
      lager = b.lager;
      // Ytan växer med skuggans marginal, så att motivet behåller sin storlek.
      yta = { ...s, w: s.w * (1 + 2 * b.marginal), h: s.h * (1 + 2 * b.marginal), ...(s.quad ? { fill: s.fill * (1 + 2 * b.marginal) } : {}), solid: true };
    }
    const ritad = printOnPhoto(yta, bild, lager, { dark: y.metod === "brodyr" || y.metod === "stick" || y.mork, soft: y.mjuk && y.metod !== "brodyr" });
    // Masken och klippytan: där motivet inte ska synas står fotot som det var.
    if (y.mask?.length || y.klipp?.length) {
      const behall = new Uint8Array(S * S);
      for (const poly of y.mask ?? []) fyll(behall, S, poly.map(iPx));
      if (y.klipp?.length) {
        const inne = new Uint8Array(S * S);
        fyll(inne, S, y.klipp.map(iPx));
        for (let i = 0; i < behall.length; i++) if (!inne[i]) behall[i] = 1;
      }
      for (let i = 0; i < behall.length; i++) if (behall[i]) for (let c = 0; c < 4; c++) ritad[i * 4 + c] = bild.data[i * 4 + c];
    }
    bild = { data: ritad, width: S, height: S };
  }
  const png = await sharp(Buffer.from(bild.data.buffer, bild.data.byteOffset, bild.data.length), { raw: { width: S, height: S, channels: 4 } })
    .extract({ left: Math.floor(ox), top: Math.floor(oy), width: W, height: H })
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

/** Fotots bakgrund: medelvärdet av hörnen (studiofoton har en jämn botten). */
async function bakgrund(png: Buffer): Promise<{ r: number; g: number; b: number }> {
  const { data, info } = await sharp(png).resize(16, 16, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const hornen = [0, info.width - 1, (info.height - 1) * info.width, info.height * info.width - 1];
  const s = hornen.reduce((a, i) => [a[0] + data[i * 3], a[1] + data[i * 3 + 1], a[2] + data[i * 3 + 2]], [0, 0, 0]);
  return { r: Math.round(s[0] / 4), g: Math.round(s[1] / 4), b: Math.round(s[2] / 4) };
}

/**
 * Bilden i ett format. `hel`: produkten får aldrig beskäras (studio, galge, vikt, detalj, grupp) – den ryms på fotots
 * egen bakgrund. Annars fylls formatet och beskärs runt `fokus` (person och lifestyle). JPEG, utom PNG för `png`.
 */
export async function iFormat(png: Buffer, f: FormatId, o: { hel: boolean; fokus?: { x: number; y: number }; png?: boolean } = { hel: true }): Promise<Buffer> {
  const { bredd, hojd } = FORMAT[f];
  const meta = await sharp(png).metadata();
  const [W, H] = [meta.width || 1, meta.height || 1];
  let bild: Sharp;
  if (o.hel) {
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
    const left = Math.max(0, Math.min(sw - bredd, Math.round(fx - bredd / 2)));
    const top = Math.max(0, Math.min(sh - hojd, Math.round(fy - hojd / 2)));
    const stor = await sharp(png).resize(sw, sh, { kernel: "lanczos3" }).toBuffer();
    bild = sharp(stor).extract({ left, top, width: bredd, height: hojd });
  }
  return o.png ? bild.png().toBuffer() : bild.flatten({ background: "#ffffff" }).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer();
}
