import sharp from "sharp";
import { printOnPhoto, type Surface } from "@/lib/newwave/printSurface";
import { egenFarg, iFotot, ytanIBild } from "./bas";
import { lasFoto } from "./foto";
import type { Underlag } from "./motiv";
import type { EgenProduktData, EgenYta, Ruta, Teknik } from "./typer";

/** En egen produkt med motivet på, ritad på produktens eget foto med teknikens utseende. */

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const ljus = (hex: string) => {
  const [r, g, b] = rgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

/** Motivets ruta i produktens ruta: mitt i ytan, i sin verkliga storlek mot ytans mått. */
export function motivetsRuta(yta: EgenYta, m: { breddMm: number; hojdMm: number }): Ruta {
  const [w, h] = [(yta.w * m.breddMm) / yta.breddMm, (yta.h * m.hojdMm) / yta.hojdMm];
  return { x: yta.x + (yta.w - w) / 2, y: yta.y + (yta.h - h) / 2, w, h };
}

/**
 * Teknikens yta i motivet: trådarna i ett broderi, väven i ett emblem, och gravyren som produktens egen yta i en annan
 * ton. `trad` är en tråds bredd i bildpunkter.
 */
function tekstur(px: Buffer, w: number, h: number, teknik: Teknik, garment: string, trad: number) {
  if (teknik === "gravyr") {
    const L = ljus(garment);
    const ton = rgb(garment).map((v) => Math.round(L < 0.45 ? v + (225 - v) * 0.62 : v * 0.5));
    for (let i = 0; i < px.length; i += 4) {
      [px[i], px[i + 1], px[i + 2]] = ton;
      px[i + 3] = Math.round(px[i + 3] * 0.88);
    }
    return;
  }
  if (teknik !== "broderi" && teknik !== "vavt") return;
  const a = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : px[(y * w + x) * 4 + 3]);
  const alfa = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) alfa[y * w + x] = a(x, y);
  const steg = Math.max(1, Math.round(trad));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!px[i + 3]) continue;
      // Broderi: snedställda stygn. Väv: varp och väft i varannan ruta.
      const monster = teknik === "broderi" ? Math.sin(((x + y * 0.45) / trad) * Math.PI) : Math.sin((x / trad) * Math.PI) * Math.sin((y / trad) * Math.PI);
      // Kanten vänd mot ljuset (uppe till vänster) är ljusare, och den bortvända mörkare: tråden har höjd.
      const upp = y >= steg && x >= steg ? alfa[(y - steg) * w + x - steg] : 0;
      const ner = y + steg < h && x + steg < w ? alfa[(y + steg) * w + x + steg] : 0;
      const kant = (upp < 128 ? 0.12 : 0) - (ner < 128 ? 0.16 : 0);
      const k = 1 + monster * (teknik === "broderi" ? 0.09 : 0.05) + kant;
      for (let c = 0; c < 3; c++) px[i + c] = Math.max(0, Math.min(255, px[i + c] * k + (k > 1 ? (k - 1) * 40 : 0)));
    }
}

/** Gravyren som bild: motivet i den ton som ytan får på en produkt i färgen. */
export async function gravyrton(png: Buffer, garment: string): Promise<Buffer> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  tekstur(data, info.width, info.height, "gravyr", garment, 1);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

/** Skuggan som ett emblem eller broderi kastar: motivets form, svart och mjuk, en aning större och nedflyttad. */
async function skugga(png: Buffer, w: number, h: number, mjuk: number): Promise<{ data: Buffer; w: number; h: number; pad: number }> {
  const pad = Math.ceil(mjuk * 3);
  const { data, info } = await sharp(png).resize(w, h, { fit: "fill" }).extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } }).ensureAlpha().extractChannel(3).blur(Math.max(0.5, mjuk)).raw().toBuffer({ resolveWithObject: true });
  const ut = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0; i < info.width * info.height; i++) ut[i * 4 + 3] = Math.round(data[i * info.channels] * 0.42);
  return { data: ut, w: info.width, h: info.height, pad };
}

export async function egenMockup(data: EgenProduktData, yta: EgenYta, garment: string, u: Pick<Underlag, "png" | "breddMm" | "hojdMm" | "lapp">, size: number): Promise<Buffer | null> {
  const farg = egenFarg(data, garment);
  const foto = farg?.foton[yta.vy];
  const fil = foto && (await lasFoto(foto.id));
  if (!farg || !foto || !fil) return null;
  const r = iFotot(motivetsRuta(yta, u), foto.ruta);
  const s = ytanIBild(yta, r);
  const [w, h] = [Math.max(1, Math.round(r.w * size * 2)), Math.max(1, Math.round(r.h * size * 2))];
  const photo = await sharp(fil.data).resize(size, size, { fit: "fill" }).ensureAlpha().raw().toBuffer();
  const logo = await sharp(u.png).resize(w, h, { fit: "fill" }).ensureAlpha().raw().toBuffer();
  const pxPerMm = w / u.breddMm;
  tekstur(logo, w, h, yta.teknik, farg.hex, Math.max(1.6, pxPerMm * (yta.teknik === "broderi" ? 0.45 : 0.3)));
  let bild: { data: Buffer | Uint8ClampedArray; width: number; height: number } = { data: photo, width: size, height: size };
  const upphojd = yta.teknik === "broderi" || yta.teknik === "vavt";
  if (upphojd) {
    const sk = await skugga(u.png, w, h, Math.max(1, pxPerMm * (u.lapp ? 0.7 : 0.35)));
    const vaxt: Surface = { ...s, w: (s.w * sk.w) / w, h: (s.h * sk.h) / h, cy: s.cy + (pxPerMm * 0.35) / (size * 2) };
    bild = { ...bild, data: printOnPhoto(vaxt, { data: photo, width: size, height: size }, { data: sk.data, width: sk.w, height: sk.h }, { dark: true, soft: false }) };
  }
  // Broderi, emblem, gravyr och tampongtryck täcker produktens färg. En transfer tar upp tygets ljus, som på plaggen.
  const tackande = yta.teknik !== "dtf" || ljus(farg.hex) < 0.5;
  const ut = printOnPhoto(s, bild, { data: logo, width: w, height: h }, { dark: tackande, soft: yta.teknik === "dtf" && !yta.rundad });
  return sharp(Buffer.from(ut.buffer, ut.byteOffset, ut.byteLength), { raw: { width: size, height: size, channels: 4 } })
    .jpeg({ quality: 86 })
    .toBuffer();
}
