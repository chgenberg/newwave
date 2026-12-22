import { Worker } from "node:worker_threads";

/**
 * Raderna i ett kalkylark (.xlsx), lästa i en egen tråd. exceljs läser hela filen i ett svep utan att släppa fram något
 * annat, och en fil på några megabyte tar många sekunder: på servern stod då alla andra anrop still. Tråden har sitt
 * eget minne, så en fil som är för stor för det stoppar bara sin egen läsning.
 *
 * Ett kalkylark är en zip-fil, och en liten fil kan packas upp till flera gigabyte. Därför läses den uppackade storleken
 * ur zip-filens innehållsförteckning först, och sedan packas filerna upp för att räknas, eftersom siffran går att ljuga om.
 */

export type ExcelFel = "stor" | "trasig";
export type Las = {
  /** Högsta uppackade storlek i byte, för alla filer i kalkylarket tillsammans. */
  tak: number;
  /** Trådens minne i MB, och hur länge den får hålla på. */
  minneMb: number;
  sekunder: number;
  /** Läsningen slutar efter så här många rader. */
  rader: number;
  kolumner: number;
  /** Lagets lista: första bladet, cellerna som de visas, utan tomma rader. Annars första bladet med mer än en rad, och tomma rader står kvar så att radnumren stämmer. */
  lista?: boolean;
};

/** Körs i tråden. Skriven som text för att inte buntas: paketen läses ur node_modules, som när servern läser dem. */
const KOD = `
const { parentPort, workerData } = require("node:worker_threads");
const zlib = require("node:zlib");
const JSZip = require("jszip");
const Excel = require("exceljs");
const { data, tak, rader: hogst, kolumner, lista } = workerData;
class Stor extends Error {}

/** Storleken filen verkligen får, eller Stor så fort den går över det som är kvar. */
async function uppackad(d, kvar) {
  if (d.compression.magic !== "\\x08\\x00") return d.compressedContent.length;
  let n = 0;
  const z = zlib.createInflateRaw({ chunkSize: 1 << 18 });
  z.end(d.compressedContent);
  for await (const bit of z) if ((n += bit.length) > kvar) throw new Stor();
  return n;
}

const cell = (v) => {
  if (v === null || v === undefined) return "";
  if (typeof v !== "object") return String(v).trim();
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if ("richText" in v) return v.richText.map((x) => x.text).join("").trim();
  if ("hyperlink" in v) return String(typeof v.text === "object" ? cell(v.text) : (v.text ?? v.hyperlink)).trim();
  if ("result" in v) return cell(v.result);
  return "";
};

(async () => {
  const filer = Object.values((await JSZip.loadAsync(data)).files).filter((f) => !f.dir).map((f) => f._data);
  if (filer.reduce((n, d) => n + d.uncompressedSize, 0) > tak) throw new Stor();
  let kvar = tak;
  for (const d of filer) if ((kvar -= await uppackad(d, kvar)) < 0) throw new Stor();

  const bok = new Excel.Workbook();
  await bok.xlsx.load(data);
  // Raderna som finns, inte alla nummer: en enda cell på rad en miljon ger annars en miljon varv. Bredden räknas en gång.
  const ifyllda = (s) => Object.keys(s._rows).map(Number).filter((i) => s._rows[i].hasValues);
  const blad = (!lista && bok.worksheets.find((s) => ifyllda(s).length > 1)) || bok.worksheets[0];
  const plats = blad ? ifyllda(blad) : [];
  const bredd = Math.min(plats.reduce((n, i) => Math.max(n, blad._rows[i].cellCount), 0), kolumner);
  let [bit, antal] = [[], 0];
  const tom = [];
  const lagg = (r) => {
    if (antal++ < hogst) bit.push(r);
    if (bit.length < 5000) return;
    parentPort.postMessage(bit);
    bit = [];
  };
  for (const i of plats) {
    while (!lista && antal < i && antal < hogst) lagg(tom);
    if (antal >= hogst) break;
    const rad = blad._rows[i];
    const ut = [];
    for (let k = 1; k <= (lista ? Math.min(rad.cellCount, kolumner) : bredd); k++) {
      const c = rad.findCell(k);
      ut.push(!c ? "" : lista ? c.text.replace(/\\s+/g, " ").trim() : cell(c.value));
    }
    lagg(ut);
  }
  parentPort.postMessage(bit);
  parentPort.postMessage("klar");
})().catch((e) => parentPort.postMessage(e instanceof Stor ? "stor" : "trasig"));
`;

function kor(b: Buffer, las: Las): Promise<string[][] | ExcelFel> {
  return new Promise((klar, fel) => {
    const { minneMb, sekunder, ...val } = las;
    const data = new Uint8Array(b);
    const trad = new Worker(KOD, { eval: true, execArgv: [], workerData: { ...val, data }, transferList: [data.buffer], resourceLimits: { maxOldGenerationSizeMb: minneMb } });
    const rader: string[][] = [];
    const klocka = setTimeout(() => slut("stor"), sekunder * 1000);
    const slut = (svar: string[][] | ExcelFel) => {
      clearTimeout(klocka);
      klar(svar);
      void trad.terminate();
    };
    trad.on("message", (m: string[][] | "klar" | ExcelFel) => {
      if (typeof m === "string") return slut(m === "klar" ? rader : m);
      for (const r of m) rader.push(r);
    });
    trad.on("error", (e: NodeJS.ErrnoException) => (e.code === "ERR_WORKER_OUT_OF_MEMORY" ? slut("stor") : fel(e)));
    trad.on("exit", () => (clearTimeout(klocka), fel(new Error("läsningen av Excelfilen avbröts"))));
  });
}

/** En fil i taget per slag av läsning, så att flera stora filer inte tar minnet tillsammans och en lista slipper vänta på försäljningen. */
const koer = new Map<boolean, Promise<unknown>>();

export function lasKalkylark(b: Buffer, las: Las): Promise<string[][] | ExcelFel> {
  const slag = Boolean(las.lista);
  const svar = (koer.get(slag) ?? Promise.resolve()).then(() => kor(b, las));
  koer.set(slag, svar.catch(() => {}));
  return svar;
}
