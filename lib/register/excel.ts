import { spawn } from "node:child_process";

/**
 * Raderna i ett kalkylark (.xlsx), lästa i en egen process. exceljs läser hela filen i ett svep utan att släppa fram
 * något annat, och en fil på några megabyte tar många sekunder: på servern stod då alla andra anrop still. Det är en
 * process och inte en tråd för att minnet tar slut i den ensam: när V8 inte får plats med en stor tabell i en tråd
 * stannar hela servern, vilken gräns tråden än har.
 *
 * Ett kalkylark är en zip-fil, och en liten fil kan packas upp till flera gigabyte. Därför läses den uppackade storleken
 * ur zip-filens innehållsförteckning först, och sedan packas filerna upp för att räknas, eftersom siffran går att ljuga
 * om. Cellernas text har samma tak: en lång text som står en gång i filen kan visas i tusentals celler.
 */

export type ExcelFel = "stor" | "trasig";
export type Las = {
  /** Högsta uppackade storlek i byte för alla filer i kalkylarket tillsammans, och högsta antal tecken i cellerna. */
  tak: number;
  /** Processens minne i MB, och hur länge den får hålla på. */
  minneMb: number;
  sekunder: number;
  /** Läsningen slutar efter så här många rader. */
  rader: number;
  kolumner: number;
  /** Lagets lista: första bladet, cellerna som de visas, utan tomma rader. Annars första bladet med mer än en rad, och tomma rader står kvar så att radnumren stämmer. */
  lista?: boolean;
};

/** Körs i processen. Skriven som text för att inte buntas: paketen läses ur node_modules, som när servern läser dem. */
const KOD = `
const zlib = require("node:zlib");
const JSZip = require("jszip");
const Excel = require("exceljs");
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

/** Cellen som den visas i arket. En länk med formaterad text och en formel med ett fel ger annars något som inte är text. */
const visad = (c) => {
  let text;
  try { text = c.text; } catch {}
  return typeof text === "string" && text !== "[object Object]" ? text : cell(c.value);
};

async function las({ data, tak, rader: hogst, kolumner, lista }) {
  const filer = Object.values((await JSZip.loadAsync(data)).files).filter((f) => !f.dir).map((f) => f._data);
  if (filer.reduce((n, d) => n + d.uncompressedSize, 0) > tak) throw new Stor();
  let kvar = tak;
  for (const d of filer) if ((kvar -= await uppackad(d, kvar)) < 0) throw new Stor();

  const bok = new Excel.Workbook();
  // En rullista på en hel kolumn blir annars en post per rad i arket, en miljon stycken.
  await bok.xlsx.load(data, { ignoreNodes: ["dataValidations"] });
  // Raderna som finns, inte alla nummer: en enda cell på rad en miljon ger annars en miljon varv. Bredden räknas en gång.
  const ifyllda = (s) => Object.keys(s._rows).map(Number).filter((i) => s._rows[i].hasValues);
  const blad = (!lista && bok.worksheets.find((s) => ifyllda(s).length > 1)) || bok.worksheets[0];
  const plats = blad ? ifyllda(blad) : [];
  const bredd = Math.min(plats.reduce((n, i) => Math.max(n, blad._rows[i].cellCount), 0), kolumner);
  let [bit, antal, tecken, skickat] = [[], 0, 0, 0];
  const tom = [];
  const lagg = (r) => void (antal++ < hogst && bit.push(r));
  for (const i of plats) {
    while (!lista && antal < i && antal < hogst) lagg(tom);
    if (antal >= hogst) break;
    const rad = blad._rows[i];
    const ut = [];
    for (let k = 1; k <= (lista ? Math.min(rad.cellCount, kolumner) : bredd); k++) {
      const c = rad.findCell(k);
      const text = !c ? "" : lista ? visad(c) : cell(c.value);
      if ((tecken += text.length) > tak) throw new Stor();
      ut.push(lista ? text.replace(/\\s+/g, " ").trim() : text);
    }
    lagg(ut);
    if (bit.length < 5000 && tecken - skickat < 4e6) continue;
    await new Promise((r) => process.send(bit, r));
    [bit, skickat] = [[], tecken];
  }
  process.send(bit);
  return "klar";
}
// Den som läser stänger processen när allt har kommit fram.
process.on("message", (val) => las(val).catch((e) => (e instanceof Stor ? "stor" : "trasig")).then((slut) => process.send(slut)));
`;

function kor(b: Buffer, las: Las): Promise<string[][] | ExcelFel> {
  return new Promise((klar, fel) => {
    const { minneMb, sekunder, ...val } = las;
    // Bara det läsningen behöver av miljön: tidszonen avgör hur ett datum skrivs i en lista.
    const env = { NODE_ENV: process.env.NODE_ENV, TZ: process.env.TZ };
    const barn = spawn(process.execPath, [`--max-old-space-size=${minneMb}`, "-e", KOD], { env, serialization: "advanced", stdio: ["ignore", "ignore", "inherit", "ipc"] });
    const rader: string[][] = [];
    const slut = (svar: string[][] | ExcelFel | Error) => {
      clearTimeout(klocka);
      if (svar instanceof Error) fel(svar);
      else klar(svar);
      barn.kill("SIGKILL");
    };
    const klocka = setTimeout(() => slut("stor"), sekunder * 1000);
    barn.on("message", (m: string[][] | "klar" | ExcelFel) => {
      if (typeof m === "string") return slut(m === "klar" ? rader : m);
      for (const r of m) rader.push(r);
    });
    barn.on("error", slut);
    // Slut på minnet: Node avbryter sig själv, eller så stoppar systemet processen.
    barn.on("exit", (kod, signal) => slut(signal ? "stor" : new Error(`läsningen av Excelfilen avbröts (${kod})`)));
    barn.send({ ...val, data: b }, (e) => e && slut(e));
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
