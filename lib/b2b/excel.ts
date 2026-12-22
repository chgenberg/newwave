import ExcelJS from "exceljs";
import { personligText } from "@/lib/namn/regler";
import { excelStrom } from "@/lib/oversikt/bok";
import { B2B_STATUS_NAMN, type B2bOrder, KANAL_NAMN, MOMS } from "./order";

/**
 * Ordrarna som Excel (krav 11.4, 15.5): en order med sina rader, eller hela listan med ett blad för ordrarna och ett
 * för raderna. Färgen, New Waves artikelnummer och trycket följer med. Utan rätt att se priser finns inga
 * priskolumner i filen. Samma stil som översiktens Excel (lib/oversikt/excel.ts).
 */
const MORK = "FF1D1D1F";
const KR = '#,##0.00 "kr"';
type Kolumn<T> = { rubrik: string; bredd: number; format?: string; pris?: boolean; /** Bara när någon rad har namn eller nummer. */ namn?: boolean; /** Bara när någon halsduk har en egen text. */ text?: boolean; varde: (r: T) => ExcelJS.CellValue };

function flik<T>(bok: ExcelJS.Workbook, namn: string, kolumner: Kolumn<T>[], rader: T[], priser: boolean) {
  const kol = kolumner.filter((k) => (priser || !k.pris) && (!k.namn || rader.some((r) => k.varde(r) !== null)));
  const ark = bok.addWorksheet(namn, { views: [{ state: "frozen", ySplit: 1, xSplit: 0 }] });
  ark.columns = kol.map((k) => ({ header: k.rubrik, width: k.bredd, style: k.format ? { numFmt: k.format } : {} }));
  const r = ark.getRow(1);
  r.font = { bold: true, color: { argb: "FFFFFFFF" } };
  r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MORK } };
  r.alignment = { vertical: "middle", wrapText: true };
  r.height = 28;
  for (const rad of rader) ark.addRow(kol.map((k) => k.varde(rad) ?? null));
  ark.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rader.length + 1), column: kol.length } };
  return ark;
}

const dag = (s?: string) => (s ? new Date(s) : null);
const LEVERANS = (o: B2bOrder) => [o.leverans.namn, o.leverans.foretag, o.leverans.adress, [o.leverans.postnr, o.leverans.ort].filter(Boolean).join(" ")].filter(Boolean).join(", ");

type Orderrad = { o: B2bOrder; r: B2bOrder["rader"][number] };
const RADER: Kolumn<Orderrad>[] = [
  { rubrik: "Order", bredd: 12, varde: ({ o }) => o.number },
  { rubrik: "Klubb", bredd: 28, varde: ({ o }) => o.clubName },
  { rubrik: "Produkt", bredd: 40, varde: ({ r }) => r.title },
  { rubrik: "Artikel", bredd: 16, varde: ({ r }) => r.sku },
  { rubrik: "New Waves artikelnummer", bredd: 20, varde: ({ r }) => r.plagg.nw?.sku ?? r.plagg.nw?.nr ?? null },
  { rubrik: "Färg", bredd: 18, varde: ({ r }) => r.plagg.farg?.namn ?? null },
  { rubrik: "Färgkod", bredd: 10, varde: ({ r }) => r.plagg.farg?.kod ?? null },
  { rubrik: "Storlek", bredd: 10, varde: ({ r }) => r.size },
  { rubrik: "Antal", bredd: 8, varde: ({ r }) => r.qty },
  { rubrik: "Namn", bredd: 20, namn: true, varde: ({ r }) => r.personlig?.namn || null },
  { rubrik: "Nummer", bredd: 9, namn: true, varde: ({ r }) => r.personlig?.nummer ?? null },
  { rubrik: "Egen text", bredd: 28, namn: true, text: true, varde: ({ r }) => (r.personlig?.text ? personligText(r.personlig) : null) },
  { rubrik: "Restnoteras", bredd: 12, varde: ({ r }) => r.saknas || null },
  { rubrik: "À-pris exkl. moms", bredd: 14, format: KR, pris: true, varde: ({ r }) => r.pris },
  { rubrik: "Summa exkl. moms", bredd: 14, format: KR, pris: true, varde: ({ r }) => (r.pris === null ? null : Math.round(r.pris * r.qty * 100) / 100) },
  { rubrik: "Design", bredd: 24, varde: ({ r }) => r.plagg.tryck?.design ?? null },
  { rubrik: "Texter", bredd: 22, varde: ({ r }) => r.plagg.tryck?.texter ?? null },
  { rubrik: "Tryckyta", bredd: 18, varde: ({ r }) => r.plagg.tryck?.yta ?? null },
  { rubrik: "Metod", bredd: 14, varde: ({ r }) => r.plagg.tryck?.metod ?? null },
  { rubrik: "Bredd cm", bredd: 10, varde: ({ r }) => r.plagg.tryck?.breddCm ?? null },
  { rubrik: "Höjd cm", bredd: 10, varde: ({ r }) => r.plagg.tryck?.hojdCm ?? null },
  { rubrik: "Tryckfil", bredd: 38, varde: ({ r }) => r.plagg.tryck?.fil ?? null },
  { rubrik: "Referens hos New Wave", bredd: 34, varde: ({ r }) => r.plagg.nw?.referens ?? null },
];
/** Sist, och bara när någon av ordrarna har en: bolagets egen produkt, som New Wave inte levererar. */
const EGEN: Kolumn<Orderrad> = { rubrik: "Egen produkt", bredd: 14, varde: ({ r }) => (r.plagg.egen ? "Ja" : null) };

const ORDRAR: Kolumn<B2bOrder>[] = [
  { rubrik: "Order", bredd: 12, varde: (o) => o.number },
  { rubrik: "Läge", bredd: 16, varde: (o) => B2B_STATUS_NAMN[o.status] },
  { rubrik: "Klubb", bredd: 28, varde: (o) => o.clubName },
  { rubrik: "Kund", bredd: 24, varde: (o) => o.kund ?? null },
  { rubrik: "Kanal", bredd: 14, varde: (o) => KANAL_NAMN[o.kanal] ?? o.kanal },
  { rubrik: "Skapad", bredd: 12, format: "yyyy-mm-dd", varde: (o) => dag(o.createdAt) },
  { rubrik: "Bekräftad", bredd: 12, format: "yyyy-mm-dd", varde: (o) => dag(o.bekraftadAt) },
  { rubrik: "Skickad", bredd: 12, format: "yyyy-mm-dd", varde: (o) => dag(o.skickadAt) },
  { rubrik: "Antal", bredd: 8, varde: (o) => o.rader.reduce((s, r) => s + r.qty, 0) },
  { rubrik: "Netto", bredd: 14, format: KR, pris: true, varde: (o) => (o.prisSaknas ? null : o.netto) },
  { rubrik: "Moms", bredd: 14, format: KR, pris: true, varde: (o) => (o.prisSaknas ? null : Math.round(o.netto * MOMS * 100) / 100) },
  { rubrik: "Totalt", bredd: 14, format: KR, pris: true, varde: (o) => (o.prisSaknas ? null : Math.round(o.netto * (1 + MOMS) * 100) / 100) },
  { rubrik: "Referens", bredd: 20, varde: (o) => o.referens ?? null },
  { rubrik: "Leverans", bredd: 44, varde: LEVERANS },
  { rubrik: "Kontakt", bredd: 34, varde: (o) => [o.leverans.kontakt, o.leverans.telefon, o.leverans.epost].filter(Boolean).join(" · ") || null },
  { rubrik: "Meddelande", bredd: 34, varde: (o) => o.notering ?? null },
  { rubrik: "Referens hos New Wave", bredd: 22, varde: (o) => o.externRef ?? null },
  { rubrik: "Spårning", bredd: 30, varde: (o) => [o.sparning.transportor, o.sparning.nummer].filter(Boolean).join(" ") || null },
];

/** En order, eller flera: bladen Ordrar och Rader. */
export async function orderExcel(ordrar: B2bOrder[], opt: { priser: boolean }): Promise<Buffer> {
  const bok = new ExcelJS.Workbook();
  bok.creator = "Next Wave";
  bok.created = new Date();
  flik(bok, "Ordrar", ORDRAR, ordrar, opt.priser);
  const rader = ordrar.flatMap((o) => o.rader.map((r) => ({ o, r })));
  flik(bok, "Rader", rader.some(({ r }) => r.plagg.egen) ? [...RADER, EGEN] : RADER, rader, opt.priser);
  return Buffer.from(await bok.xlsx.writeBuffer());
}

/** Hela listan med ordrar, som skrivs medan den skickas: samma blad som `orderExcel`, utan tak på antalet. */
export function orderStrom(ordrar: () => AsyncIterable<B2bOrder>, opt: { priser: boolean; namn: string; /** Om någon rad har namn eller nummer, eller är en egen produkt: annars finns inte kolumnerna. */ medNamn: boolean; medText?: boolean; medEgna: boolean }): Response {
  const rader = async function* () {
    for await (const o of ordrar()) for (const r of o.rader) yield { o, r };
  };
  return excelStrom(opt.namn, opt.priser, async (b) => {
    await b.blad("Ordrar", ORDRAR, ordrar());
    await b.blad("Rader", [...RADER.filter((k) => (opt.medNamn || !k.namn) && (opt.medText || !k.text)), ...(opt.medEgna ? [EGEN] : [])], rader());
  });
}
