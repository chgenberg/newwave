import { Potrace } from "potrace";
import sharp, { type Sharp } from "sharp";
import { colorsOf, flattenSvg, toSvg } from "../newwave/vector/svg";
import { type Box, pathBounds, unionBox } from "../newwave/vector/path";
import { ConvertError, convertDesign } from "../newwave/wordmark/convert";

/**
 * Ett klubbmärke till vektor, utan AI och utan någon tjänst utanför servern. En SVG, PDF, AI eller EPS läses som den
 * är; en bild ritas om med samma motor som designimporten (lib/newwave/wordmark/convert.ts). Resultatet byggs alltid
 * om från grunden till fyllda former – inget skript, ingen länk och ingen inbäddad bild kan följa med till trycket –
 * och ritas tillbaka till bild och jämförs med originalet, så att den som granskar ser hur trogen den är.
 *
 * Samma mått används av scripts/club-logos-vector.ts, som ritar om registrets svenska märken.
 */

/** Minsta långsida som går att rita om; under det blir småtext och detaljer gissningar. */
export const MIN_PX = 160;
/** Högsta andel av märkets bildpunkter som får skilja sig tydligt mellan original och vektor. */
export const MAX_AVVIKELSE = 0.06;
/** Samma storlek som designimporten ritar om i (SIDE i convert.ts), så att siluetten hamnar rätt. */
const SIDE = 1600;

/**
 * Hur trogen vektorn är: båda ritas på vitt i samma storlek, och andelen av märkets bildpunkter (de som inte är
 * bakgrund i någon av bilderna) där färgen skiljer sig tydligt räknas. Kanterna får vara lite mjukare i originalet.
 */
export async function avvikelse(original: Buffer, svg: string): Promise<number> {
  const W = 600;
  const flat = (img: Sharp) => img.flatten({ background: "#FFFFFF" }).resize(W, W, { fit: "contain", background: "#FFFFFF" }).removeAlpha().blur(1).raw().toBuffer();
  const [a, b] = await Promise.all([flat(sharp(original)), flat(sharp(Buffer.from(svg), { density: 150 }))]);
  let ink = 0;
  let off = 0;
  for (let i = 0; i < a.length; i += 3) {
    const white = (x: Buffer) => x[i] > 245 && x[i + 1] > 245 && x[i + 2] > 245;
    if (white(a) && white(b)) continue;
    ink++;
    const d = Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]);
    if (d > 70) off++;
  }
  return ink ? off / ink : 1;
}

/**
 * Märkets siluett i bakgrundens färg, att lägga underst. Designimporten tar bort bakgrundsfärgen överallt – rätt för
 * ett ordmärke, men i ett klubbmärke är det vita inne i skölden en del av märket och ska synas vitt även på ett mörkt
 * plagg. Bakgrunden avgörs som i importen (genomskinlig kant, annars kantens vanligaste färg); det som inte går att nå
 * från kanten genom bakgrund är märket. Siluetten krymps två bildpunkter så att den aldrig sticker ut bakom kanten.
 */
export async function underlagg(png: Buffer) {
  const { data, info } = await sharp(png).rotate().resize(SIDE, SIDE, { fit: "inside", kernel: "lanczos3" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [W, H] = [info.width, info.height];
  const n = W * H;
  const border: number[] = [];
  for (let x = 0; x < W; x++) border.push(x, n - W + x);
  for (let y = 1; y < H - 1; y++) border.push(y * W, y * W + W - 1);
  const clear = border.filter((p) => data[p * 4 + 3] < 128).length > border.length / 2;
  let paper: [number, number, number] | null = null;
  if (!clear) {
    const bins = new Map<number, [number, number, number, number]>();
    for (const p of border) {
      const [r, g, b] = [data[p * 4], data[p * 4 + 1], data[p * 4 + 2]];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const s = bins.get(key) ?? [0, 0, 0, 0];
      bins.set(key, [s[0] + 1, s[1] + r, s[2] + g, s[3] + b]);
    }
    const [c, r, g, b] = [...bins.values()].sort((x, y) => y[0] - x[0])[0];
    paper = [r / c, g / c, b / c];
  }
  const isBg = (p: number) => data[p * 4 + 3] < 128 || (paper !== null && (data[p * 4] - paper[0]) ** 2 + (data[p * 4 + 1] - paper[1]) ** 2 + (data[p * 4 + 2] - paper[2]) ** 2 < 48 ** 2);
  // Utsidan: bakgrund som går att nå från kanten.
  const outside = new Uint8Array(n);
  const stack = new Int32Array(n);
  let top = 0;
  const reach = (p: number) => {
    outside[p] = 1;
    stack[top++] = p;
  };
  for (const p of border) if (isBg(p) && !outside[p]) reach(p);
  while (top) {
    const p = stack[--top];
    const [x, y] = [p % W, (p / W) | 0];
    for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) if (q >= 0 && !outside[q] && isBg(q)) reach(q);
  }
  // Märket utan utsidan, krympt två bildpunkter.
  const gray = Buffer.alloc(n, 255);
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      const p = y * W + x;
      let inside = true;
      for (let dy = -2; dy <= 2 && inside; dy++) for (let dx = -2; dx <= 2 && inside; dx++) if (outside[p + dy * W + dx]) inside = false;
      if (inside) gray[p] = 0;
    }
  const mask = await sharp(gray, { raw: { width: W, height: H, channels: 1 } }).png({ compressionLevel: 0 }).toBuffer();
  const color = !paper || paper.every((v) => v > 235) ? "#FFFFFF" : `#${paper.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  const tag = await new Promise<string>((resolve, reject) => {
    const t = new Potrace({ turdSize: 50, alphaMax: 1, optCurve: true, optTolerance: 0.2, threshold: 128, blackOnWhite: true });
    t.loadImage(mask, (err) => (err ? reject(err) : resolve(t.getPathTag(color))));
  });
  const d = /\sd="([^"]+)"/.exec(tag)?.[1]?.trim();
  // Originalet utan utsidan, att jämföra vektorn med: en panel eller ruta som märket låg på hör inte till märket,
  // men bakgrundsfärgen inne i märket gör det.
  const cut = Buffer.from(data);
  for (let p = 0; p < n; p++) if (outside[p]) cut[p * 4 + 3] = 0;
  const cleaned = await sharp(cut, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
  return { path: d ? `<path d="${d}" fill="${color}" fill-rule="nonzero"/>` : "", cleaned };
}

export type VektorMarke = {
  svg: string;
  /** Vektorn ritad 1 600 bildpunkter stort, med genomskinlig bakgrund. */
  png: Buffer;
  /** "vektor": filen var vektor. "omritad": en bild som ritats om. */
  metod: "vektor" | "omritad";
  /** Andelen av märket som skiljer sig tydligt från originalet, 0–1. */
  avvikelse: number;
  farger: string[];
};

const SVG_START = /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE[^>[]*>\s*)*<svg[\s>]/i;
export const arSvg = (b: Buffer) => SVG_START.test(b.subarray(0, 4000).toString("utf8").replace(/^\uFEFF/, ""));
const arPdf = (b: Buffer) => b.subarray(0, 1024).includes("%PDF");
const arEps = (b: Buffer) => b.subarray(0, 4).toString("latin1") === "%!PS" || (b[0] === 0xc5 && b[1] === 0xd0);

const farger = (svg: string) => [...new Set([...svg.matchAll(/fill="(#[0-9a-fA-F]{6})"/g)].map((m) => m[1].toUpperCase()))];

async function rita(svg: string, sida: number): Promise<Buffer> {
  const meta = await sharp(Buffer.from(svg)).metadata();
  const lang = Math.max(meta.width || 1, meta.height || 1);
  return sharp(Buffer.from(svg), { density: Math.min(2400, Math.max(1, (72 * sida) / lang)), limitInputPixels: 80_000_000 })
    .resize(sida, sida, { fit: "inside" })
    .png()
    .toBuffer();
}

/** En PDF-sida har ofta en vit platta under allt; den hör till papperet, inte till märket. */
function utanPapper(svg: ReturnType<typeof flattenSvg>) {
  const [forsta, ...ovriga] = svg.shapes;
  if (!forsta || !ovriga.length || forsta.fill.toUpperCase() !== "#FFFFFF" || forsta.segs.length > 7) return svg;
  const b = pathBounds(forsta.segs);
  if (!b || b.w < svg.box.w * 0.995 || b.h < svg.box.h * 0.995 || forsta.segs.some((x) => x[0] === "C")) return svg;
  let box: Box | null = null;
  for (const x of ovriga) box = unionBox(box, pathBounds(x.segs));
  return box ? { ...svg, shapes: ovriga, box } : svg;
}

/** Märket ritat om från en bild: beskuret, uppskalat om det är litet, och med det vita inne i märket kvar som vitt. */
async function omritad(bild: Buffer): Promise<VektorMarke> {
  const beskuren = await sharp(bild).rotate().ensureAlpha().trim({ threshold: 24 }).png().toBuffer().catch(() => bild);
  const m = await sharp(beskuren).metadata().catch(() => null);
  if (!m?.width || !m.height) throw new ConvertError("Filen går inte att läsa. Välj SVG, PDF, PNG eller JPG.");
  const lang = Math.max(m.width, m.height);
  if (lang < MIN_PX) throw new ConvertError(`Märket är för litet (${lang} bildpunkter). Välj en bild på minst ${MIN_PX}, helst 1 000, eller en SVG eller PDF.`);
  const inne = lang < 600 ? await sharp(beskuren).resize(600, 600, { fit: "inside", kernel: "lanczos3" }).png().toBuffer() : beskuren;
  const under = await underlagg(inne);
  const svg = (await convertDesign(inne)).svg.replace(/(<svg[^>]*>)/, `$1${under.path}`);
  // Samma rensning som för en uppladdad vektor, och tätt kring märket.
  const ren = toSvg(flattenSvg(svg));
  return { svg: ren, png: await rita(ren, SIDE), metod: "omritad", avvikelse: await avvikelse(under.cleaned, svg), farger: farger(ren) };
}

/** Märket i filen som vektor. Kastar `ConvertError` med ett svenskt besked när filen inte går att använda. */
export async function markeTillVektor(bytes: Buffer): Promise<VektorMarke> {
  if (!arSvg(bytes) && !arPdf(bytes) && !arEps(bytes)) return omritad(bytes);
  const kalla = arSvg(bytes) ? bytes.toString("utf8").replace(/^\uFEFF/, "") : (await convertDesign(bytes)).svg;
  if (/<!ENTITY/i.test(kalla)) throw new ConvertError("SVG-filen innehåller något som inte är tillåtet. Spara om den och försök igen.");
  let platt: ReturnType<typeof flattenSvg>;
  try {
    platt = utanPapper(flattenSvg(kalla));
  } catch {
    throw new ConvertError("SVG-filen går inte att läsa. Spara om den, eller välj en PDF, PNG eller JPG.");
  }
  if (platt.issues.some((i) => i.startsWith("Text som"))) throw new ConvertError("Märket har text som inte är gjord till konturer. Gör om texten till konturer och spara igen.");
  // Allt som ritas ska finnas kvar när formerna byggts om. Gör det inte det (streck, masker, övertoningar) ritas märket om
  // från bilden av filen i stället.
  const bild = await rita(kalla, SIDE).catch(() => null);
  if (platt.shapes.length && platt.box.w > 0 && platt.box.h > 0) {
    const svg = toSvg(platt);
    const png = await rita(svg, SIDE);
    const beskuren = bild ? await sharp(bild).trim({ threshold: 1 }).png().toBuffer().catch(() => bild) : png;
    const skillnad = await avvikelse(beskuren, svg);
    if (skillnad <= 0.02 || !bild) return { svg, png, metod: "vektor", avvikelse: skillnad, farger: colorsOf(platt).map((h) => h.toUpperCase()) };
  }
  if (!bild) throw new ConvertError("Hittade inget märke i filen.");
  return omritad(bild);
}
