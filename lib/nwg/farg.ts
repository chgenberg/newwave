import sharp from "sharp";
import type { Ruta } from "./types";

/**
 * Färgerna i New Waves produktfoton. Fotona är fotograferade och sparade i Adobe RGB (1998). De flesta original bär
 * profilen, men ungefär vart femte saknar den – med samma färgvärden som de som har den (kontrollerat mot samma plagg
 * i olika vinklar, 2 december 2026) – och bildvärdens förhandsbilder tappar den nästan alltid. Ett foto utan profil
 * är alltså ändå i Adobe RGB, och räknas om härifrån. New Wave vill ha produktbilderna i sRGB (Robin, 2 december 2026).
 */

/** Ökas när fotona räknas om på ett nytt sätt: sparade foton och mockuper görs då om. */
export const FOTO_VERSION = "srgb1";

/** Adobe RGB (1998) → linjärt ljus. Gamma 563/256. */
const ADOBE_LIN = Float64Array.from({ length: 256 }, (_, v) => (v / 255) ** 2.19921875);
/** Linjärt ljus → sRGB, i 4 096 steg. */
const STEG = 4095;
const SRGB_UT = Uint8Array.from({ length: STEG + 1 }, (_, i) => {
  const l = i / STEG;
  return Math.round(255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055));
});
/** Adobe RGB → XYZ (D65) → sRGB, som en matris på linjära värden. */
const M = [
  [1.3983557, -0.3983557, 0],
  [0, 1, 0],
  [0, -0.0429382, 1.0429382],
];
const ut = (l: number) => SRGB_UT[l <= 0 ? 0 : l >= 1 ? STEG : Math.round(l * STEG)];

/** En färg i Adobe RGB (1998) som sRGB. Färger utanför sRGB kapas till närmaste värde. */
export function adobeTillSrgb(r: number, g: number, b: number): [number, number, number] {
  const [lr, lg, lb] = [ADOBE_LIN[r], ADOBE_LIN[g], ADOBE_LIN[b]];
  return [ut(M[0][0] * lr + M[0][1] * lg), ut(lg), ut(M[2][1] * lg + M[2][2] * lb)];
}

/** Räknar om bildpunkterna från Adobe RGB till sRGB, på plats. `kanaler` är 3 eller 4; en alfakanal lämnas orörd. */
export function adobeTillSrgbBild(data: Uint8Array, kanaler: number): void {
  for (let i = 0; i + 2 < data.length; i += kanaler) {
    const lr = ADOBE_LIN[data[i]];
    const lg = ADOBE_LIN[data[i + 1]];
    const lb = ADOBE_LIN[data[i + 2]];
    data[i] = ut(M[0][0] * lr + M[0][1] * lg);
    data[i + 1] = ut(lg);
    data[i + 2] = ut(M[2][1] * lg + M[2][2] * lb);
  }
}

export const hexAv = (rgb: readonly number[]) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
export const rgbAv = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** Ett hexvärde i Adobe RGB som sRGB. */
export const adobeHexTillSrgb = (hex: string) => hexAv(adobeTillSrgb(...rgbAv(hex)));

/** Har bilden en färgprofil, och vilken? "ingen" betyder hos New Wave Adobe RGB utan profil. */
export function profilAv(icc: Buffer | undefined): "ingen" | "adobe" | "srgb" | "annan" {
  if (!icc?.length) return "ingen";
  const text = icc.toString("latin1");
  return /Adobe RGB \(1998\)/.test(text) ? "adobe" : /sRGB/i.test(text) ? "srgb" : "annan";
}

/**
 * New Waves foto i sRGB, rättvänt och på vit botten, med långsidan högst `langsida` bildpunkter, som råa bildpunkter
 * (tre kanaler). Ett foto med profil räknas om efter den; ett utan räknas om från Adobe RGB.
 */
export async function fotoISrgb(foto: Buffer, langsida: number): Promise<{ data: Buffer; width: number; height: number }> {
  const harProfil = profilAv((await sharp(foto).metadata()).icc) !== "ingen";
  const { data, info } = await sharp(foto, { ignoreIcc: !harProfil }).rotate().flatten({ background: "#ffffff" }).resize(langsida, langsida, { fit: "inside", withoutEnlargement: true }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (!harProfil) adobeTillSrgbBild(data, info.channels);
  return { data, width: info.width, height: info.height };
}

/** Medianfärgen mitt i en ruta (rutans mittersta 30 % × 30 %), som bildens värden står, utan profil. `ruta` i andelar av bilden. */
export async function mittfarg(bild: Buffer, ruta: Ruta): Promise<string | null> {
  const { data, info } = await sharp(bild, { ignoreIcc: true }).rotate().flatten({ background: "#ffffff" }).resize({ width: 300 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [x0, x1] = [Math.round((ruta.x + ruta.w * 0.35) * info.width), Math.round((ruta.x + ruta.w * 0.65) * info.width)];
  const [y0, y1] = [Math.round((ruta.y + ruta.h * 0.35) * info.height), Math.round((ruta.y + ruta.h * 0.65) * info.height)];
  const k: [number[], number[], number[]] = [[], [], []];
  for (let y = Math.max(0, y0); y < Math.min(info.height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(info.width, x1); x++) for (let c = 0; c < 3; c++) k[c].push(data[(y * info.width + x) * info.channels + c]);
  if (!k[0].length) return null;
  return hexAv(k.map((v) => v.sort((a, b) => a - b)[v.length >> 1]));
}
