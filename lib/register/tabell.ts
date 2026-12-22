import type ExcelJS from "exceljs";

/** En importerad fil som rader av text: Excel (.xlsx) eller CSV, med de avgränsare och teckentabeller Excel sparar i. */

export class TabellFel extends Error {}

/** CSV med citerade fält: semikolon, tabb eller komma, den som rubrikraden har flest av. En rad med bara en titel överst hoppas över. */
export function lasCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, "");
  const borjan = t.slice(0, 20_000).split(/\r?\n/, 20);
  const forsta = borjan.find((r) => /[;\t,]/.test(r)) ?? borjan[0];
  const sep = [";", "\t", ","].map((s) => [s, forsta.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rader: string[][] = [];
  let rad: string[] = [];
  let falt = "";
  let citat = false;
  const slutRad = () => {
    rad.push(falt.trim());
    rader.push(rad);
    rad = [];
    falt = "";
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (citat) {
      if (c !== '"') falt += c;
      else if (t[i + 1] === '"') (falt += '"'), i++;
      else citat = false;
    } else if (c === '"' && !falt.trim()) (citat = true), (falt = "");
    else if (c === sep) rad.push(falt.trim()), (falt = "");
    else if (c === "\n") slutRad();
    else if (c !== "\r") falt += c;
  }
  if (falt || rad.length) slutRad();
  return rader;
}

/** Texten ur en CSV-fil: UTF-8, UTF-16 eller den äldre teckentabell som Excel på Windows sparar i. */
export function csvText(b: Buffer): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}

const cell = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return "";
  if (typeof v !== "object") return String(v).trim();
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if ("richText" in v) return v.richText.map((x) => x.text).join("").trim();
  if ("hyperlink" in v) return String(typeof v.text === "object" ? cell(v.text as ExcelJS.CellValue) : (v.text ?? v.hyperlink)).trim();
  if ("result" in v) return cell(v.result as ExcelJS.CellValue);
  return "";
};

async function lasExcel(b: Buffer): Promise<string[][]> {
  const { default: Excel } = await import("exceljs");
  const bok = new Excel.Workbook();
  try {
    await bok.xlsx.load(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  } catch {
    throw new TabellFel("Excelfilen går inte att läsa. Spara den som .xlsx eller CSV.");
  }
  const blad = bok.worksheets.find((s) => s.actualRowCount > 1) ?? bok.worksheets[0];
  if (!blad) return [];
  const rader: string[][] = [];
  blad.eachRow({ includeEmpty: true }, (rad) => {
    const ut: string[] = [];
    for (let i = 1; i <= Math.min(blad.columnCount, 60); i++) ut.push(cell(rad.getCell(i).value));
    rader.push(ut);
  });
  return rader;
}

export const arExcel = (b: Buffer) => b.subarray(0, 2).toString("latin1") === "PK";

/** Raderna i en Excel- eller CSV-fil. Kastar `TabellFel` med en text som går att visa. */
export async function lasTabell(b: Buffer): Promise<string[][]> {
  if (arExcel(b)) return lasExcel(b);
  if (b.subarray(0, 4).toString("hex") === "d0cf11e0") throw new TabellFel("Det är en äldre Excelfil (.xls). Spara den som .xlsx eller CSV.");
  return lasCsv(csvText(b));
}
