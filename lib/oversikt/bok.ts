import { once } from "node:events";
import { PassThrough, Readable } from "node:stream";
import ExcelJS from "exceljs";

/**
 * Excel-filer som skrivs medan de skickas (New Waves krav U2 13.5): raderna läses i delar ur databasen och skrivs
 * direkt till svaret, så att en export med hundratusen rader varken fyller minnet eller låter någon vänta på att den
 * ska byggas klart. Går något fel mitt i bryts nedladdningen, så att ingen får en halv fil som ser hel ut. Stänger
 * den som laddar ner fliken slutar läsningen ur databasen.
 */

const MORK = "FF1D1D1F";
export const KR = '#,##0 "kr"';
export const KR_ORE = '#,##0.00 "kr"';
export const DAG = "yyyy-mm-dd";
export const TID = "yyyy-mm-dd hh:mm";
export const ANDEL = "+0.0%;-0.0%;0.0%";

/** En kolumn. `pris` tas bort för den som inte får se priser. */
export type Kolumn<T> = { rubrik: string; bredd: number; format?: string; pris?: boolean; varde: (r: T) => ExcelJS.CellValue };
type Rader<T> = Iterable<T> | AsyncIterable<T>;

export class Bok {
  private bok: ExcelJS.stream.xlsx.WorkbookWriter;
  constructor(
    private ut: PassThrough,
    private belopp: boolean,
  ) {
    this.bok = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: ut, useStyles: true, useSharedStrings: false });
    this.bok.creator = "Next Wave";
    this.bok.created = new Date();
  }
  /** Ett blad med rubriker, filter och en fryst första rad. `efter` är rader längst ner, till exempel filtret i ord. */
  async blad<T>(namn: string, kolumner: Kolumn<T>[], rader: Rader<T>, efter: string[] = []) {
    const kol = kolumner.filter((k) => this.belopp || !k.pris);
    const ark = this.bok.addWorksheet(namn, { views: [{ state: "frozen", ySplit: 1, xSplit: 0 }] });
    ark.columns = kol.map((k) => ({ header: k.rubrik, width: k.bredd, style: k.format ? { numFmt: k.format } : {} }));
    ark.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: kol.length } };
    const r = ark.getRow(1);
    r.font = { bold: true, color: { argb: "FFFFFFFF" } };
    r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MORK } };
    r.alignment = { vertical: "middle", wrapText: true };
    r.height = 28;
    r.commit();
    let n = 0;
    for await (const rad of rader) {
      ark.addRow(kol.map((k) => sakert(k.varde(rad)))).commit();
      // Släpp fram annat arbete då och då: en lång export ska inte stoppa servern för de andra.
      if (++n % 2000 === 0) await this.andas();
    }
    if (efter.length) {
      ark.addRow([]).commit();
      for (const t of efter) {
        const e = ark.addRow([t]);
        e.font = { italic: true, color: { argb: "FF6E6E73" } };
        e.commit();
      }
    }
    ark.commit();
  }
  klar = () => this.bok.commit();
  /** Väntar in den som laddar ner långsamt, och avbryter när ingen tar emot längre. */
  private async andas() {
    await new Promise((k) => setImmediate(k));
    if (this.ut.writableNeedDrain && !this.ut.destroyed) {
      const stopp = new AbortController();
      await Promise.race([once(this.ut, "drain", stopp), once(this.ut, "close", stopp)]).catch(() => {});
      stopp.abort();
    }
    if (this.ut.destroyed) throw new Avbruten("Nedladdningen avbröts");
  }
}

class Avbruten extends Error {}

/** Text ur en fil eller ett annat system får aldrig bli en formel i Excel; exceljs skriver den som text, tomt blir en tom cell. */
const sakert = (v: ExcelJS.CellValue): ExcelJS.CellValue => (v === "" || v === undefined ? null : v);

/** Svaret med Excel-filen, som strömmas medan `fyll` skriver bladen. */
export function excelStrom(namn: string, belopp: boolean, fyll: (b: Bok) => Promise<void>): Response {
  const ut = new PassThrough({ highWaterMark: 1 << 20 });
  const bok = new Bok(ut, belopp);
  fyll(bok)
    .then(bok.klar)
    .catch((e) => {
      if (e instanceof Avbruten) return;
      console.error("oversikt/excel", e instanceof Error ? e.message : e);
      ut.destroy(e instanceof Error ? e : new Error(String(e)));
    });
  return new Response(Readable.toWeb(ut) as ReadableStream, {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${namn}"`, "Cache-Control": "private, no-store" },
  });
}
