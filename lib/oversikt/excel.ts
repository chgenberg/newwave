import ExcelJS from "exceljs";
import { type Dashboard, type DashFilter, forandring, type Nyckeltal, orderrader } from "./dashboard";
import { KATEGORI_NAMN } from "./kategori";

/**
 * Dashboarden som Excel (krav 13.5): Nyckeltal med jämförelsen mot perioden innan, Per dag, Produkter, Klubbar,
 * Möjligheter och alla Orderrader med filter. Samma stil som prisbevakningens Excel (lib/prisbevakning/excel.ts).
 */

const MORK = "FF1D1D1F";
const KR = '#,##0 "kr"';

function flik(bok: ExcelJS.Workbook, namn: string, kolumner: { rubrik: string; bredd: number; format?: string }[], rader: ExcelJS.CellValue[][]) {
  const ark = bok.addWorksheet(namn, { views: [{ state: "frozen", ySplit: 1, xSplit: 0 }] });
  ark.columns = kolumner.map((k) => ({ header: k.rubrik, width: k.bredd, style: k.format ? { numFmt: k.format } : {} }));
  const r = ark.getRow(1);
  r.font = { bold: true, color: { argb: "FFFFFFFF" } };
  r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MORK } };
  r.alignment = { vertical: "middle", wrapText: true };
  r.height = 28;
  for (const rad of rader) ark.addRow(rad);
  ark.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rader.length + 1), column: kolumner.length } };
  return ark;
}

const NYCKELTAL: [keyof Nyckeltal, string, string?][] = [
  ["ordrar", "Ordrar"],
  ["forsaljning", "Försäljning", KR],
  ["antal", "Sålda artiklar"],
  ["snittorder", "Snittorder", KR],
  ["klubbarMedOrder", "Klubbar med ordrar"],
  ["aktivaKlubbar", "Klubbar med shop (nu)"],
  ["publiceradeArtiklar", "Publicerade artiklar (nu)"],
];

export async function dashboardExcel(f: DashFilter, d: Dashboard, rubrik: string): Promise<Buffer> {
  const bok = new ExcelJS.Workbook();
  bok.creator = "Next Wave";
  bok.created = new Date();
  const dag = (x: Date) => x.toISOString().slice(0, 10);

  const n = flik(
    bok,
    "Nyckeltal",
    [
      { rubrik: "Nyckeltal", bredd: 28 },
      { rubrik: `${dag(f.period.fran)} – ${dag(new Date(f.period.till.getTime() - 1))}`, bredd: 18 },
      { rubrik: "Perioden innan", bredd: 16 },
      { rubrik: "Förändring", bredd: 12, format: "+0.0%;-0.0%;0.0%" },
    ],
    NYCKELTAL.map(([k, namn]) => [namn, d.nu[k], d.fore[k], forandring(d.nu[k], d.fore[k])]),
  );
  NYCKELTAL.forEach(([, , format], i) => {
    if (format) for (const c of [2, 3]) n.getRow(i + 2).getCell(c).numFmt = format;
  });
  n.addRow([]);
  n.addRow([rubrik]).font = { italic: true, color: { argb: "FF6E6E73" } };

  flik(bok, d.steg === "dag" ? "Per dag" : "Per vecka", [{ rubrik: d.steg === "dag" ? "Dag" : "Vecka från", bredd: 14, format: "yyyy-mm-dd" }, { rubrik: "Ordrar", bredd: 10 }, { rubrik: "Försäljning", bredd: 14, format: KR }], d.serie.map((s) => [new Date(s.fran), s.ordrar, s.forsaljning]));
  flik(
    bok,
    "Produkter",
    [{ rubrik: "Artikelnr", bredd: 16 }, { rubrik: "Produkt", bredd: 40 }, { rubrik: "Kategori", bredd: 14 }, { rubrik: "Antal", bredd: 10 }, { rubrik: "Försäljning", bredd: 14, format: KR }],
    d.toppProdukter.map((p) => [p.sku, p.title, KATEGORI_NAMN[p.kategori], p.antal, p.forsaljning]),
  );
  flik(bok, "Klubbar", [{ rubrik: "Klubb", bredd: 34 }, { rubrik: "Id", bredd: 24 }, { rubrik: "Ordrar", bredd: 10 }, { rubrik: "Försäljning", bredd: 14, format: KR }], d.toppKlubbar.map((k) => [k.clubName, k.clubId, k.ordrar, k.forsaljning]));
  flik(bok, "Möjligheter", [{ rubrik: "Klubb", bredd: 34 }, { rubrik: "Id", bredd: 24 }, { rubrik: "Publicerade produkter", bredd: 14 }], d.mojligheter.map((k) => [k.clubName, k.clubId, k.publicerade]));
  const rader = await orderrader(f);
  flik(
    bok,
    "Orderrader",
    [
      { rubrik: "Datum", bredd: 17, format: "yyyy-mm-dd hh:mm" },
      { rubrik: "Order", bredd: 12 },
      { rubrik: "Klubb", bredd: 30 },
      { rubrik: "Artikelnr", bredd: 16 },
      { rubrik: "Produkt", bredd: 36 },
      { rubrik: "Kategori", bredd: 12 },
      { rubrik: "Storlek", bredd: 9 },
      { rubrik: "Antal", bredd: 8 },
      { rubrik: "Styckpris", bredd: 12, format: KR },
      { rubrik: "Summa", bredd: 12, format: KR },
      { rubrik: "Status", bredd: 14 },
    ],
    rader.map((r) => [new Date(r.datum), r.nummer, r.klubbnamn, r.sku, r.title, KATEGORI_NAMN[r.kategori], r.storlek ?? "", Number(r.antal), Number(r.styckpris), Number(r.summa), r.status]),
  );
  return Buffer.from(await bok.xlsx.writeBuffer());
}
