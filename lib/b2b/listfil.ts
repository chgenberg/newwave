import { lasKalkylark } from "@/lib/register/excel";
import { LISTFIL_FOR_STOR, LISTFIL_MAX } from "./listgrans";

/** Lagets lista ur en uppladdad fil: Excel eller CSV, som text med en rad per person och tabbar mellan kolumnerna. */

/** Högsta uppackade storlek för ett kalkylark. En lista på 500 rader är under en halv megabyte. */
const TAK = 20_000_000;

export async function textUrListfil(namn: string, data: Buffer): Promise<{ text: string } | { fel: string }> {
  if (!data.length) return { fel: "Filen är tom." };
  if (data.length > LISTFIL_MAX) return { fel: LISTFIL_FOR_STOR };
  // Ett kalkylark är en zip-fil, vad den än heter.
  if (data[0] === 0x50 && data[1] === 0x4b) {
    const rader = await lasKalkylark(data, { tak: TAK, minneMb: 512, sekunder: 60, rader: 501, kolumner: 20, lista: true }).catch((e) => {
      console.error("b2b/listfil", e instanceof Error ? e.message : e);
      return "trasig" as const;
    });
    if (rader === "stor") return { fel: "Filen innehåller för mycket. Spara bara listan i en egen fil." };
    if (rader === "trasig") return { fel: "Filen går inte att läsa." };
    return rader.length ? { text: rader.map((r) => r.join("\t")).join("\n") } : { fel: "Filen är tom." };
  }
  if (!/\.(csv|txt|tsv)$/i.test(namn)) return { fel: "Välj en Excel- eller CSV-fil." };
  // Excel sparar gärna CSV i Windows-1252: är texten inte giltig UTF-8 läses den som det.
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(data) };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(data) };
  }
}
