import { lasKalkylark } from "./excel";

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

/**
 * En fil med försäljning får ha 200 000 rader (lib/forsaljning/tolka.ts). Som Excel skriver dem är en rad 60 byte och en
 * cell 45, så med 25 kolumner blir det 240 MB uppackat. Raderna efter den högsta gränsen läses inte: `MARGINAL` är för
 * rubriker och tomma rader överst, så att den som läser ser att filen har för många.
 */
const TAK = 250_000_000;
const HOGST = 200_000;
const MARGINAL = 100;

async function lasExcel(b: Buffer): Promise<string[][]> {
  const rader = await lasKalkylark(b, { tak: TAK, minneMb: 2048, sekunder: 240, rader: HOGST + MARGINAL, kolumner: 60 });
  if (rader === "stor") throw new TabellFel("Excelfilen är för stor. Dela den i flera filer.");
  if (rader === "trasig") throw new TabellFel("Excelfilen går inte att läsa. Spara den som .xlsx eller CSV.");
  return rader;
}

export const arExcel = (b: Buffer) => b.subarray(0, 2).toString("latin1") === "PK";

/** Raderna i en Excel- eller CSV-fil. Kastar `TabellFel` med en text som går att visa. */
export async function lasTabell(b: Buffer): Promise<string[][]> {
  if (arExcel(b)) return lasExcel(b);
  if (b.subarray(0, 4).toString("hex") === "d0cf11e0") throw new TabellFel("Det är en äldre Excelfil (.xls). Spara den som .xlsx eller CSV.");
  return lasCsv(csvText(b));
}
