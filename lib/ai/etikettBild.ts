import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PathCommand } from "opentype.js";
import sharp from "sharp";
import { loadFontFile } from "@/lib/scarfEngine";
import { EU_IKON, type EuIkon, ikonBredd, ikonFil } from "./ikoner";
import type { Markning } from "./lage";
import { type AiTyp, aiXmp, markeraAi } from "./markning";

/**
 * Den synliga AI-märkningen, inbränd i bilderna som laddas ner (leverantörssvaret 5.2.2, 5.2.5): EU:s ikon och
 * administratörens text på en mörk platta. Den ritas bara i bilder och filmer med en AI-bild i – aldrig i tryckfiler
 * och stickfiler, som inte går hit.
 */

const FONT = "jockey-one.ttf";

const ikoner = new Map<string, Promise<string>>();
/** Ikonen som PNG (data-adress), beskuren till sina kanter. Filen i public/ai-ikoner ändras aldrig. */
function ikonBild(ikon: EuIkon, farg: "svart" | "vit"): Promise<string> {
  const fil = ikonFil(ikon, farg);
  let p = ikoner.get(fil);
  if (!p) {
    p = (async () => {
      const { hel, ruta } = EU_IKON[ikon];
      const k = 240 / ruta.h;
      const [w, h] = [Math.round(hel[0] * k), Math.round(hel[1] * k)];
      const png = await sharp(await readFile(path.join(process.cwd(), "public", fil)), { density: Math.ceil(72 * k) }).resize(w, h, { fit: "fill" }).png().toBuffer();
      const del = await sharp(png).extract({ left: Math.round(ruta.x * k), top: Math.round(ruta.y * k), width: Math.min(w - Math.round(ruta.x * k), Math.round(ruta.w * k)), height: Math.round(ruta.h * k) }).png().toBuffer();
      return `data:image/png;base64,${del.toString("base64")}`;
    })();
    p.catch(() => ikoner.delete(fil));
    ikoner.set(fil, p);
  }
  return p;
}

const n1 = (v: number) => (Math.round(v * 10) / 10).toString();

/** Texten som bana ur typsnittsfilen, med talen åtskilda (som i lib/poc/content.ts): opentypes egen packade form läses inte rätt av alla. */
const bana = (c: PathCommand[]) => {
  const r = (v: number) => (Math.round(v * 100) / 100).toString();
  return c
    .map((k) => {
      if (k.type === "M" || k.type === "L") return `${k.type}${r(k.x)} ${r(k.y)}`;
      if (k.type === "C") return `C${r(k.x1)} ${r(k.y1)} ${r(k.x2)} ${r(k.y2)} ${r(k.x)} ${r(k.y)}`;
      if (k.type === "Q") return `Q${r(k.x1)} ${r(k.y1)} ${r(k.x)} ${r(k.y)}`;
      return "Z";
    })
    .join("");
};

export type Etikett = { svg: string; w: number; h: number };

/**
 * Märkningen som SVG med övre vänstra hörnet i (0, 0), `h` hög. Hela AI-bilder får ikonen "AI GENERATED", bilder som
 * innehåller en AI-bild basikonen. Ryms märkningen inte på `maxW` blir den lägre.
 */
export async function etikett(m: Markning, typ: AiTyp, h: number, maxW = Infinity): Promise<Etikett> {
  const font = await loadFontFile(FONT);
  const ikon: EuIkon = typ === "ai" ? "genererad" : "bas";
  const size = h * 0.5;
  const ikonH = h * 0.66;
  const ikonW = m.ikon ? ikonBredd(ikon, ikonH) : 0;
  const textW = font.getAdvanceWidth(m.text, size, { letterSpacing: 0.02 });
  const [kant, luft] = [m.ikon ? h * 0.17 : h * 0.42, m.ikon ? h * 0.2 : 0];
  const w = kant + ikonW + luft + textW + h * 0.42;
  if (w > maxW) return etikett(m, typ, h * Math.max(0.3, (maxW / w) * 0.995), Infinity);
  const cap = -font.getPath("H", 0, 0, size).getBoundingBox().y1 || size * 0.7;
  const d = bana(font.getPath(m.text, 0, 0, size, { letterSpacing: 0.02 }).commands);
  const svg =
    `<rect width="${n1(w)}" height="${n1(h)}" rx="${n1(h / 2)}" fill="#111111" fill-opacity="0.82"/>` +
    (m.ikon ? `<image xlink:href="${await ikonBild(ikon, "vit")}" x="${n1(kant)}" y="${n1((h - ikonH) / 2)}" width="${n1(ikonW)}" height="${n1(ikonH)}" preserveAspectRatio="none"/>` : "") +
    `<path d="${d}" transform="translate(${n1(kant + ikonW + luft)} ${n1((h + cap) / 2)})" fill="#FFFFFF"/>`;
  return { svg, w, h };
}

/** Etiketten på plats i en större SVG. */
export const pa = (e: Etikett, x: number, y: number) => `<g transform="translate(${n1(x)} ${n1(y)})">${e.svg}</g>`;

/**
 * Bilden med märkningen: alltid i filens uppgifter (lib/ai/markning.ts), och synlig nere till vänster när
 * inställningen är "i bilden". `uppgift` är beskrivningen i filen, när den säger mer än källtypen.
 */
export async function marktBild(bild: Buffer, m: Markning, typ: AiTyp = "ai", uppgift?: string): Promise<Buffer> {
  if (m.placering !== "i") return markeraAi(bild, typ, uppgift);
  const { width = 0, height = 0, format, orientation = 1 } = await sharp(bild).metadata();
  // Rättvänd bild: med orientering 5–8 är bredden och höjden omkastade i filen.
  const [W, H] = orientation >= 5 ? [height, width] : [width, height];
  if (!W || !H) return markeraAi(bild, typ, uppgift);
  const h = Math.max(22, Math.round(Math.min(W, H) * 0.052));
  const e = await etikett(m, typ, h, W * 0.92);
  const png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.ceil(e.w)}" height="${Math.ceil(e.h)}">${e.svg}</svg>`)).png().toBuffer();
  const kant = Math.round(Math.min(W, H) * 0.028);
  // Allt i ett steg, så att bilden packas om en enda gång.
  const ut = sharp(bild)
    .rotate()
    .composite([{ input: png, left: kant, top: Math.max(0, H - kant - Math.ceil(e.h)) }])
    .withXmp(aiXmp(typ, uppgift));
  return format === "png" ? ut.png().toBuffer() : ut.jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}
