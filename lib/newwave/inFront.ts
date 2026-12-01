import sharp from "sharp";

/**
 * Det som hänger framför ett tryck på ett foto – hoodiens snören och hylsor – läggs tillbaka ovanpå trycket. Ett
 * brösttryck på en hoodie trycks med snörena undanlagda; på bilden ska de ligga över trycket, inte under det.
 *
 * Gemensamt för Gräsrot 360 (lib/newwave/grasrot/mockup.ts) och New Waves blankplagg (lib/nwg/bas.ts).
 */

const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);

/** Det som hänger framför ett tryck (hoodiens snören och hylsor): linjer i bildpunkter med sin bredd. */
export type FrontLine = { width: number; line: [number, number][] };

/** Linjerna som gråskala `width` × `height`, med mjuk kant; `dx`, `dy` och `blur` ger deras skugga. */
async function lineMask(front: FrontLine[], width: number, height: number, o: { dx?: number; dy?: number; blur?: number } = {}) {
  const lines = front.map((f) => `<polyline points="${f.line.map(([x, y]) => `${x + (o.dx ?? 0)},${y + (o.dy ?? 0)}`).join(" ")}" stroke-width="${f.width}"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%"/><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">${lines}</g></svg>`;
  const raw = await sharp(Buffer.from(svg)).blur(o.blur ?? 0.6).greyscale().raw().toBuffer();
  return Float32Array.from(raw, (v) => v / 255);
}

/** Lägger tillbaka det som hänger framför trycket (`base` är fotot utan tryck, RGBA), med en svag skugga på trycket. */
export async function inFront(out: Uint8ClampedArray, base: Uint8ClampedArray, width: number, height: number, front: FrontLine[]) {
  const [mask, shadow] = await Promise.all([lineMask(front, width, height), lineMask(front, width, height, { dx: 2.5, dy: 3, blur: 3 })]);
  for (let i = 0; i < mask.length; i++) {
    const printed = clamp((Math.abs(out[i * 4] - base[i * 4]) + Math.abs(out[i * 4 + 1] - base[i * 4 + 1]) + Math.abs(out[i * 4 + 2] - base[i * 4 + 2])) / 60);
    const dim = 1 - 0.4 * shadow[i] * printed;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = out[i * 4 + k] * dim * (1 - mask[i]) + base[i * 4 + k] * mask[i];
  }
}
