import ExcelJS from "exceljs";
import { butikRader, rapportRader, type Rad } from "./rapport";
import { LANDER, LAND_KODER } from "./typer";

/**
 * Prisbevakningen som Excel: Sammanfattning, Alla länder, en flik per land, Butiker och Om rapporten. Varje prisrad
 * har länken till sidan där priset hittades och källan. Alla prisflikar har filter och fast rubrikrad, så att det går
 * att filtrera på plagg, land, butik och avvikelse direkt i Excel.
 */

const MORK = "FF1D1D1F";
const LJUS = "FFF5F5F7";
const ROD = "FFFDECEA";
const GUL = "FFFFF4E5";
const GRON = "FFE8F5EE";

type Kol = { rubrik: string; bredd: number; varde: (r: Rad) => ExcelJS.CellValue; format?: string };
const KOLUMNER: Kol[] = [
  { rubrik: "Varumärke", bredd: 11, varde: (r) => r.varumarke },
  { rubrik: "Land", bredd: 11, varde: (r) => r.landNamn },
  { rubrik: "Butik", bredd: 24, varde: (r) => r.butik },
  { rubrik: "Artikelnr", bredd: 12, varde: (r) => r.artikelnr },
  { rubrik: "Färgkod", bredd: 9, varde: (r) => r.fargkod },
  { rubrik: "Produkt", bredd: 36, varde: (r) => r.produkt },
  { rubrik: "Kategori", bredd: 18, varde: (r) => r.kategori },
  { rubrik: "Pris", bredd: 10, varde: (r) => r.pris, format: "#,##0.00" },
  { rubrik: "Valuta", bredd: 7, varde: (r) => r.valuta },
  { rubrik: "Kampanj", bredd: 9, varde: (r) => (r.kampanj ? "Ja" : "") },
  { rubrik: "Ordinarie pris (butik)", bredd: 12, varde: (r) => r.ordinarie, format: "#,##0.00" },
  { rubrik: "Riktpris (Craft)", bredd: 12, varde: (r) => r.riktpris, format: "#,##0.00" },
  { rubrik: "Avvikelse mot riktpris", bredd: 12, varde: (r) => r.avvikelse, format: "+0.0%;-0.0%;0.0%" },
  { rubrik: "Pris i EUR", bredd: 10, varde: (r) => (r.prisEur === null ? null : Math.round(r.prisEur * 100) / 100), format: "#,##0.00 \"€\"" },
  { rubrik: "Förändring sedan förra körningen", bredd: 13, varde: (r) => r.forandring, format: "+0.0%;-0.0%;0.0%" },
  { rubrik: "I lager", bredd: 8, varde: (r) => (r.iLager === null ? "" : r.iLager ? "Ja" : "Nej") },
  { rubrik: "Matchning", bredd: 22, varde: (r) => r.matchat + (r.osaker && r.matchat !== "Artikelnr (färg ej bekräftad)" ? " (osäker)" : "") },
  { rubrik: "Källa", bredd: 20, varde: (r) => r.kalla },
  { rubrik: "Länk till priset", bredd: 60, varde: (r) => ({ text: r.url, hyperlink: r.url }) },
  { rubrik: "Senast sett", bredd: 17, varde: (r) => new Date(r.senast), format: "yyyy-mm-dd hh:mm" },
  { rubrik: "EAN (alla storlekar)", bredd: 30, varde: (r) => r.ean },
];

function rubrikrad(ark: ExcelJS.Worksheet, rad: number) {
  const r = ark.getRow(rad);
  r.font = { bold: true, color: { argb: "FFFFFFFF" } };
  r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MORK } };
  r.alignment = { vertical: "middle", wrapText: true };
  r.height = 32;
}

function prisflik(bok: ExcelJS.Workbook, namn: string, rader: Rad[], medLand = true) {
  const kol = KOLUMNER.filter((k) => medLand || k.rubrik !== "Land");
  const ark = bok.addWorksheet(namn, { views: [{ state: "frozen", ySplit: 1, xSplit: 0 }] });
  ark.columns = kol.map((k) => ({ header: k.rubrik, width: k.bredd, style: k.format ? { numFmt: k.format } : {} }));
  rubrikrad(ark, 1);
  for (const r of rader) {
    const rad = ark.addRow(kol.map((k) => k.varde(r)));
    const avv = kol.findIndex((k) => k.rubrik === "Avvikelse mot riktpris") + 1;
    if (r.egen) rad.font = { color: { argb: "FF6E6E73" } };
    if (r.osaker) rad.getCell(kol.findIndex((k) => k.rubrik === "Matchning") + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: GUL } };
    if (r.avvikelse !== null && avv > 0) rad.getCell(avv).fill = { type: "pattern", pattern: "solid", fgColor: { argb: r.avvikelse <= -0.1 ? ROD : r.avvikelse >= 0.05 ? GUL : GRON } };
    const lank = kol.findIndex((k) => k.rubrik === "Länk till priset") + 1;
    rad.getCell(lank).font = { color: { argb: "FF0B57D0" }, underline: true };
  }
  ark.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rader.length + 1), column: kol.length } };
  return ark;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

export async function byggExcel(): Promise<Buffer> {
  const [rader, butiker] = await Promise.all([rapportRader(), butikRader()]);
  const bok = new ExcelJS.Workbook();
  bok.creator = "Next Wave prisbevakning";
  bok.created = new Date();

  // ── Sammanfattning ─────────────────────────────────────────────────────────────────────────────────────────────
  const sam = bok.addWorksheet("Sammanfattning", { views: [{ showGridLines: false }] });
  sam.columns = [{ width: 30 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 18 }, { width: 18 }, { width: 14 }, { width: 60 }];
  sam.addRow(["Craft prisbevakning"]).font = { bold: true, size: 18 };
  const senast = rader.reduce((m, r) => (r.senast > m ? r.senast : m), "");
  sam.addRow([`Körd ${senast ? new Date(senast).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" }) : "–"} · ${new Set(rader.map((r) => r.nyckel)).size} artiklar · ${LAND_KODER.map((l) => LANDER[l].namn).join(", ")}`]).font = { color: { argb: "FF6E6E73" } };
  sam.addRow(["Riktpris = Crafts eget ordinarie pris i landet (craftsportswear.com). Varje pris har en länk till sidan där det hittades."]).font = { color: { argb: "FF6E6E73" }, italic: true };
  sam.addRow([]);
  const h = sam.addRow(["Land", "Artiklar med pris", "Butiker med träff", "Priser (utom Craft)", "Under riktpris", "Medianavvikelse"]);
  rubrikrad(sam, h.number);
  for (const l of LAND_KODER) {
    const iLand = rader.filter((r) => r.land === l && !r.egen);
    const avv = iLand.map((r) => r.avvikelse).filter((x): x is number => x !== null);
    const rad = sam.addRow([LANDER[l].namn, new Set(iLand.map((r) => r.nyckel)).size, new Set(iLand.map((r) => r.butikId)).size, iLand.length, avv.filter((x) => x < -0.005).length, median(avv)]);
    rad.getCell(6).numFmt = "+0.0%;-0.0%;0.0%";
  }
  sam.addRow([]);
  sam.addRow(["Största avvikelser under riktpris"]).font = { bold: true, size: 13 };
  // Lagerstatusen står med: ett slutsålt plagg med restpris i butik (XXL visar t.ex. 100,- när det bara finns kvar i varuhus) ser annars ut som ett fel.
  const h2 = sam.addRow(["Produkt", "Land", "Butik", "Pris", "Riktpris", "Avvikelse", "I lager online", "Länk"]);
  rubrikrad(sam, h2.number);
  for (const r of rader.filter((r) => !r.egen && r.avvikelse !== null && !r.osaker).sort((a, b) => a.avvikelse! - b.avvikelse!).slice(0, 25)) {
    const rad = sam.addRow([`${r.produkt} (${r.artikelnr}-${r.fargkod})`, r.landNamn, r.butik, `${r.pris.toLocaleString("sv-SE")} ${r.valuta}`, `${r.riktpris!.toLocaleString("sv-SE")} ${r.valuta}`, r.avvikelse, r.iLager === null ? "" : r.iLager ? "Ja" : "Nej", { text: r.url, hyperlink: r.url }]);
    rad.getCell(6).numFmt = "+0.0%;-0.0%;0.0%";
    rad.getCell(8).font = { color: { argb: "FF0B57D0" }, underline: true };
  }

  // ── Prisflikarna ───────────────────────────────────────────────────────────────────────────────────────────────
  prisflik(bok, "Alla länder", rader);
  for (const l of LAND_KODER) prisflik(bok, LANDER[l].namn, rader.filter((r) => r.land === l), false);

  // ── Butiker och metod ─────────────────────────────────────────────────────────────────────────────────────────
  const b = bok.addWorksheet("Butiker", { views: [{ state: "frozen", ySplit: 1 }] });
  b.columns = [{ header: "Land", width: 12 }, { header: "Butik", width: 26 }, { header: "Webbplats", width: 26 }, { header: "Status", width: 14 }, { header: "Så hittas priserna", width: 22 }, { header: "Anteckning", width: 60 }];
  rubrikrad(b, 1);
  for (const r of butiker) b.addRow([r.land, r.butik, r.doman, r.status, r.metod, r.anteckning]);
  b.autoFilter = { from: { row: 1, column: 1 }, to: { row: butiker.length + 1, column: 6 } };

  const om = bok.addWorksheet("Om rapporten", { views: [{ showGridLines: false }] });
  om.columns = [{ width: 110 }];
  for (const t of [
    "Om rapporten",
    "",
    "Priserna läses från butikernas egna produktsidor (sidans strukturerade produktdata, samma som Google läser). Varje rad har länken till sidan och tidpunkten.",
    "Matchning: EAN = någon av artikelns EAN-koder hör till sidans egen produkt (säkrast). Artikelnr + färg = Crafts artikelnummer med färgkod står i sidans produktdata, text eller produktbild. Artikelnr (färg ej bekräftad) = bara modellen är bekräftad – gulmarkerad. (osäker) = färgen eller priset per färg gick inte att bekräfta.",
    "Rekommenderade produkter på en sida ('andra köpte', 'liknande') räknas aldrig: en sida som uppger ett annat artikelnummer, eller bara andra EAN-koder, är ingen träff. Har en butik artikeln på flera sidor visas den säkraste.",
    "Riktpris: Crafts eget ordinarie pris i landet på craftsportswear.com, tills Craft levererar sina rekommenderade priser. Avvikelse = (pris − riktpris) / riktpris, i samma valuta.",
    "Färger i Avvikelse: rött = minst 10 % under riktpris, grönt = nära riktpris, gult = över riktpris.",
    "Pris i EUR: omräknat med ECB:s referenskurs samma dag.",
    "Butiker som blockerar automatisk läsning (CAPTCHA eller 403) kringgås inte; de står som Blockerad under Butiker och behöver en annan källa.",
  ]) om.addRow([t]).font = t === "Om rapporten" ? { bold: true, size: 14 } : {};
  for (const ark of bok.worksheets) ark.properties.tabColor = { argb: ark.name === "Sammanfattning" ? MORK : LJUS };

  return Buffer.from(await bok.xlsx.writeBuffer());
}
