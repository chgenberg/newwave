import ExcelJS from "exceljs";

/** Lagets lista ur en uppladdad fil: Excel eller CSV, som text med en rad per person och tabbar mellan kolumnerna. */

const MAX = 2_000_000;

export async function textUrListfil(namn: string, data: Buffer): Promise<{ text: string } | { fel: string }> {
  if (!data.length) return { fel: "Filen är tom." };
  if (data.length > MAX) return { fel: "Filen är för stor – max 2 MB." };
  // Ett kalkylark är en zip-fil, vad den än heter.
  if (data[0] === 0x50 && data[1] === 0x4b) {
    try {
      const bok = new ExcelJS.Workbook();
      await bok.xlsx.load(data as unknown as ArrayBuffer);
      const rader: string[] = [];
      bok.worksheets[0]?.eachRow((rad) => {
        if (rader.length > 500) return;
        const celler: string[] = [];
        for (let i = 1; i <= Math.min(rad.cellCount, 20); i++) celler.push(rad.getCell(i).text.replace(/\s+/g, " ").trim());
        rader.push(celler.join("\t"));
      });
      return rader.length ? { text: rader.join("\n") } : { fel: "Filen är tom." };
    } catch {
      return { fel: "Filen går inte att läsa." };
    }
  }
  if (!/\.(csv|txt|tsv)$/i.test(namn)) return { fel: "Välj en Excel- eller CSV-fil." };
  // Excel sparar gärna CSV i Windows-1252: är texten inte giltig UTF-8 läses den som det.
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(data) };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(data) };
  }
}
