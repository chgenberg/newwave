import sharp from "sharp";
import { deltaE, hexToRgb, rgbToHex } from "@/lib/scarf";
import { crestColors } from "@/lib/scarfClub";

/**
 * Klubbens märke i färgpaketets garner. Märkets färger läses ur bilden som stickas: klubbuppslagets färger kommer ur
 * registrets märke, och kan sakna en färg som vektormärket har (vitt i ett märke med genomskinlig botten). Utan den
 * blir hela märket ett garn, och bara plattan bakom syns.
 */
export async function markesfarger(marke: Buffer): Promise<string[]> {
  return (await crestColors(marke)).map((c) => c.hex);
}

/** Under den här andelen av formerna är märket en enfärgad fläck på halsduken. */
export const MARKET_SYNS = 0.25;
/** Tydlig skillnad mellan två färger i märket (deltaE). */
const FORM = 35;
/** Så få former har bara ett märke som är enfärgat från början. */
const ENFARGAT = 150;

/** Andelen av märkets former – färgskiftena inne i märket – som finns kvar när varje färg fått sitt närmaste garn. */
export async function markesform(marke: Buffer, garner: readonly string[]): Promise<number> {
  if (!garner.length) return 0;
  const { data, info } = await sharp(marke).resize(120, 120, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const narmast = new Map<string, number>();
  const farg: (string | null)[] = [];
  for (let i = 0; i < data.length; i += 4) farg.push(data[i + 3] < 200 ? null : rgbToHex([data[i], data[i + 1], data[i + 2]]));
  const garn = (hex: string) => {
    let n = narmast.get(hex);
    if (n === undefined) narmast.set(hex, (n = garner.reduce((b, g, k) => (deltaE(g, hex) < deltaE(garner[b], hex) ? k : b), 0)));
    return n;
  };
  let [alla, kvar] = [0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = farg[y * w + x];
      if (!a) continue;
      // Två bildelement bort, så att en utjämnad kant räknas som ett färgskifte.
      for (const [dx, dy] of [[2, 0], [0, 2]]) {
        const b = x + dx < w && y + dy < h ? farg[(y + dy) * w + x + dx] : null;
        if (!b || deltaE(a, b) < FORM) continue;
        alla++;
        if (garn(a) !== garn(b)) kvar++;
      }
    }
  return alla < ENFARGAT ? 1 : kvar / alla;
}

/** Märket ritat i garnerna, varje färg i sitt närmaste: så syns det om ytterkanten får bottnens garn och behöver en platta. */
export async function iGarnerna(marke: Buffer, garner: readonly string[]): Promise<Buffer> {
  if (!garner.length) return marke;
  const { data, info } = await sharp(marke).resize(600, 600, { fit: "inside", withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgb = garner.map(hexToRgb);
  const minne = new Map<number, number>();
  for (let i = 0; i < data.length; i += 4) {
    const nyckel = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    let n = minne.get(nyckel);
    if (n === undefined) {
      const hex = rgbToHex([data[i], data[i + 1], data[i + 2]]);
      minne.set(nyckel, (n = garner.reduce((b, g, k) => (deltaE(g, hex) < deltaE(garner[b], hex) ? k : b), 0)));
    }
    data.set(rgb[n], i);
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}
