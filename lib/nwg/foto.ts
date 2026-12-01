import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { nwgBild } from "./client";
import { nwgPlagg } from "./sortiment";
import { type NwgBild, type Ruta, VINKLAR, type Vinkel } from "./types";

/**
 * New Waves produktfoton hos oss, till mockuper, placeringsbilder och gränssnittet. Fotot hämtas en gång från New
 * Waves bildvärd – originalet (3 000 × 4 000), annars förhandsbilden – och sparas på volymen som JPEG med långsidan
 * 2 000 bildpunkter. Den kvadratiska varianten, med fotot mitt på vit botten, sparas per storlek bredvid.
 *
 * Bredvid fotot ligger adressen det gjordes av (`.kalla`). Byter New Wave bild får fotot en ny adress i sortimentet
 * vid nästa synk, och då hämtas det om.
 */

/** Fotona på volymen: `<produktnummer>/<färgkod>-<vinkel>.jpg`, och `…-<sida>.jpg` för de kvadratiska. */
export const FOTO_DIR = path.join(process.cwd(), ".data", "nwg", "foto");

const LANGSIDA = 2000;
const KVADRAT_MIN = 200;
const KVADRAT_MAX = 2000;
/** Storlekarna som används i gränssnittet och mockuperna. Bara de sparas på volymen; andra ritas vid varje anrop. */
const SPARADE = [480, 800, 1200, 1600];
/** Originalen är 1–3 MB. */
const ORIGINAL_TIMEOUT_MS = 60_000;
/** Ett foto som fick göras av förhandsbilden prövas mot originalet igen efter ett dygn. */
const NYTT_FORSOK_MS = 24 * 60 * 60_000;
/** Produktnummer och färgkod hamnar i filnamnet: bara siffror. */
const SIFFROR = /^[0-9]{1,20}$/;

type Foto = { bild: NwgBild; fil: string; vad: string };

/** Fotot i sortimentet och dess fil på volymen, eller null när plagget, färgen eller vinkeln inte finns. */
function fotoAv(nr: string, fargkod: string, vinkel: Vinkel): Foto | null {
  if (!SIFFROR.test(nr) || !SIFFROR.test(fargkod) || !VINKLAR.includes(vinkel)) return null;
  const bild = nwgPlagg(nr)?.farger.find((f) => f.kod === fargkod)?.bilder[vinkel];
  return bild ? { bild, fil: path.join(FOTO_DIR, nr, `${fargkod}-${vinkel}.jpg`), vad: `${nr}-${fargkod} ${vinkel}` } : null;
}

/** Skriver atomiskt (en ny fil som byter namn), så att ett foto aldrig läses halvskrivet. */
async function skriv(fil: string, data: Buffer | string): Promise<void> {
  await mkdir(path.dirname(fil), { recursive: true });
  const tmp = `${fil}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, fil);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

/** Samtidiga anrop för samma fil delar på ett arbete. */
const pagar = new Map<string, Promise<unknown>>();
function delad<T>(nyckel: string, gor: () => Promise<T>): Promise<T> {
  let p = pagar.get(nyckel) as Promise<T> | undefined;
  if (!p) {
    p = gor().finally(() => pagar.delete(nyckel));
    pagar.set(nyckel, p);
  }
  return p;
}

const originalAv = (url: string) => url.replace("/preview/", "/original/");

/**
 * Fotot som JPEG med långsidan högst 2 000 bildpunkter, rättvänt och på vit botten (några av New Waves bilder är PNG).
 *
 * Originalen bär färgprofilen Adobe RGB, men New Waves bildvärd tar bort den ur förhandsbilderna utan att räkna om
 * färgerna. Vi gör likadant (`ignoreIcc`): färgvärdena behålls som de står. Då ser fotot ut som New Waves egna
 * förhandsbilder, vare sig det gjorts av originalet eller av förhandsbilden, och stämmer med färgen som synken mätt
 * (`hex`). Med profilen blir starka färger tydligt klarare – Club Red #D81435 i stället för #B91B37.
 */
const somJpeg = (foto: Buffer) =>
  sharp(foto, { ignoreIcc: true }).rotate().flatten({ background: "#ffffff" }).resize(LANGSIDA, LANGSIDA, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer({ resolveWithObject: true });

/** Hämtar originalet och gör om det. Går det inte, eller är det inte samma bild som förhandsbilden, används förhandsbilden. */
async function hamtaFoto(f: Foto): Promise<{ data: Buffer; kalla: string }> {
  const original = originalAv(f.bild.url);
  if (original !== f.bild.url) {
    try {
      const { data, info } = await somJpeg(await nwgBild(original, ORIGINAL_TIMEOUT_MS));
      // Rutan, måttlinjen och tryckytan är uppmätta i förhandsbilden: originalet duger bara om det är samma bild i större format.
      if (Math.abs(info.width / info.height - f.bild.bredd / f.bild.hojd) < 0.01) return { data, kalla: original };
      console.warn(`nwg/foto ${f.vad}: originalet har ett annat format än förhandsbilden – förhandsbilden används`);
    } catch (e) {
      console.warn(`nwg/foto ${f.vad}: originalet gick inte att hämta – förhandsbilden används (${e instanceof Error ? e.message : e})`);
    }
  }
  return { data: (await somJpeg(await nwgBild(f.bild.url))).data, kalla: f.bild.url };
}

/** Ser till att fotot ligger på volymen och är gjort av bildens nuvarande adress. */
function sakra(f: Foto): Promise<void> {
  return delad(f.fil, async () => {
    const [kalla, finns] = await Promise.all([readFile(`${f.fil}.kalla`, "utf8").catch(() => null), stat(f.fil).catch(() => null)]);
    if (finns && (kalla === originalAv(f.bild.url) || (kalla === f.bild.url && Date.now() - finns.mtimeMs < NYTT_FORSOK_MS))) return;
    const foto = await hamtaFoto(f);
    await skriv(f.fil, foto.data);
    await skriv(`${f.fil}.kalla`, foto.kalla);
  });
}

/**
 * Produktfotot för plagget i färgen och vinkeln, som JPEG med långsidan 2 000 bildpunkter (förhandsbildens storlek om
 * originalet inte går att hämta). Null när plagget, färgen eller vinkeln inte finns i sortimentet. Går fotot inte att
 * hämta från New Wave kastas `NwgFel`.
 */
export async function nwgFoto(nr: string, fargkod: string, vinkel: Vinkel): Promise<Buffer | null> {
  const f = fotoAv(nr, fargkod, vinkel);
  if (!f) return null;
  await sakra(f);
  return readFile(f.fil);
}

const avrunda = (v: number) => Math.round(v * 100_000) / 100_000;

/** En ruta i fotot (i andelar av fotot) uttryckt i andelar av den kvadratiska bilden, där fotot ligger mitt på vit botten. */
export function rutaIKvadrat(ruta: Ruta, bredd: number, hojd: number): Ruta {
  const sida = Math.max(bredd, hojd);
  const bx = bredd / sida;
  const by = hojd / sida;
  return { x: avrunda((1 - bx) / 2 + ruta.x * bx), y: avrunda((1 - by) / 2 + ruta.y * by), w: avrunda(ruta.w * bx), h: avrunda(ruta.h * by) };
}

/**
 * Samma foto mitt på en vit kvadrat, `size` × `size` bildpunkter (200–2 000), som JPEG. `ruta` är plaggets ruta i
 * andelar av kvadraten. Null när plagget, färgen eller vinkeln inte finns i sortimentet.
 */
export async function nwgFotoKvadrat(nr: string, fargkod: string, vinkel: Vinkel, size: number): Promise<{ data: Buffer; ruta: Ruta } | null> {
  const f = fotoAv(nr, fargkod, vinkel);
  if (!f) return null;
  const sida = Math.round(Math.min(KVADRAT_MAX, Math.max(KVADRAT_MIN, Number.isFinite(size) ? size : 800)));
  const fil = f.fil.replace(/\.jpg$/, `-${sida}.jpg`);
  const data = await delad(fil, async () => {
    await sakra(f);
    const sparas = SPARADE.includes(sida);
    if (sparas) {
      // Kvadraten gäller så länge den är nyare än fotot den gjordes av.
      const [kvadrat, foto] = await Promise.all([stat(fil).catch(() => null), stat(f.fil)]);
      if (kvadrat && kvadrat.mtimeMs >= foto.mtimeMs) return readFile(fil);
    }
    const ut = await sharp(await readFile(f.fil)).resize(sida, sida, { fit: "contain", background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
    if (sparas) await skriv(fil, ut);
    return ut;
  });
  return { data, ruta: rutaIKvadrat(f.bild.ruta, f.bild.bredd, f.bild.hojd) };
}
