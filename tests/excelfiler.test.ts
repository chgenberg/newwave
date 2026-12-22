import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { textUrListfil } from "@/lib/b2b/listfil";
import { lasKalkylark } from "@/lib/register/excel";
import { lasTabell, TabellFel } from "@/lib/register/tabell";

/** Excelfilerna som laddas upp: läsningen stoppar inte servern, och en liten fil kan inte packas upp till hur mycket som helst. */

/** Ett kalkylark med raderna som Excel skriver dem, utan att gå genom exceljs. `efter` är det som står efter raderna i bladet. */
async function ark(rader: string, extra: Record<string, string> = {}, efter = ""): Promise<Buffer> {
  const zip = new JSZip();
  const doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const rel = (delar: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${delar}</Relationships>`;
  zip.file("_rels/.rels", rel(`<Relationship Id="r1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/>`));
  zip.file("xl/workbook.xml", `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${doc}"><sheets><sheet name="Blad1" sheetId="1" r:id="r1"/></sheets></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", rel(`<Relationship Id="r1" Type="${doc}/worksheet" Target="worksheets/sheet1.xml"/>`));
  zip.file("xl/worksheets/sheet1.xml", `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rader}</sheetData>${efter}</worksheet>`);
  for (const [namn, text] of Object.entries(extra)) zip.file(namn, text);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
const rad = (nr: number, ...v: (string | number)[]) => `<row r="${nr}">${v.map((x, i) => `<c r="${String.fromCharCode(65 + i)}${nr}"${typeof x === "number" ? `><v>${x}</v>` : ` t="str"><v>${x}</v>`}</c>`).join("")}</row>`;

/** Kör och mäter hela tiden och det längsta stoppet i händelseloopen, i sekunder. */
async function mat<T>(gor: () => Promise<T>): Promise<{ svar: T; tid: number; stopp: number }> {
  const borjan = performance.now();
  let [sist, stopp] = [borjan, 0];
  const tick = () => {
    const nu = performance.now();
    stopp = Math.max(stopp, nu - sist);
    sist = nu;
  };
  const klocka = setInterval(tick, 5);
  try {
    const svar = await gor();
    await new Promise((r) => setTimeout(r, 10));
    return { svar, tid: (performance.now() - borjan) / 1000, stopp: stopp / 1000 };
  } finally {
    clearInterval(klocka);
  }
}

test("en Excelfil med 20 000 rader läses på sekunder, och servern svarar på annat under tiden", { timeout: 60_000 }, async () => {
  const fil = await ark(Array.from({ length: 20_000 }, (_, i) => rad(i + 1, `Klubb ${i}`, "2026-05-01", i, 199.5, "Tröja", "M", "Röd", `SO-${i}`)).join(""));
  const { svar, tid, stopp } = await mat(() => lasTabell(fil));
  assert.equal(svar.length, 20_000);
  assert.deepEqual(svar[19_999], ["Klubb 19999", "2026-05-01", "19999", "199.5", "Tröja", "M", "Röd", "SO-19999"]);
  assert.ok(tid < 45, `läsningen tog ${tid.toFixed(1)} s`);
  assert.ok(stopp < 3, `servern stod still ${stopp.toFixed(1)} s`);
});

test("tomma rader går fort och behåller radnumren, och läsningen slutar vid högsta antalet", { timeout: 60_000 }, async () => {
  const glest = await lasTabell(await ark(rad(1, "Klubb", "Antal") + rad(4, "Åsa BK", 3) + rad(50_000, "Sist", 1)));
  assert.equal(glest.length, 50_000);
  assert.deepEqual([glest[0], glest[1], glest[3], glest[49_999]], [["Klubb", "Antal"], [], ["Åsa BK", "3"], ["Sist", "1"]]);
  // En enda cell långt nedanför allt annat: inte fler rader än att gränsen på 200 000 syns.
  const langst = await lasTabell(await ark(rad(1, "Klubb", "Antal") + rad(90_000_000, "Sist", 1)));
  assert.equal(langst.length, 200_100);
});

test("cellerna läses som förut: datum, formler, länkar, formaterad text och ett blad med bara en rad först", async () => {
  const bok = new ExcelJS.Workbook();
  bok.addWorksheet("Om filen").addRow(["Försäljning"]);
  const blad = bok.addWorksheet("Rader");
  blad.addRow(["Datum", "Summa", "Webb", "Namn"]);
  blad.addRow([new Date(Date.UTC(2026, 4, 1)), { formula: "1+1", result: 2 }, { text: "aik.se", hyperlink: "https://aik.se" }, { richText: [{ text: "Åsa " }, { font: { bold: true }, text: "BK" }] }]);
  assert.deepEqual(await lasTabell(Buffer.from(await bok.xlsx.writeBuffer())), [["Datum", "Summa", "Webb", "Namn"], ["2026-05-01", "2", "aik.se", "Åsa BK"]]);
});

test("lagets lista läser en länk med formaterad text, och en formel med ett fel blir tom", async () => {
  const bok = new ExcelJS.Workbook();
  const blad = bok.addWorksheet("Laget");
  blad.addRow(["Namn", "Nummer", "E-post"]);
  blad.addRow(["Åsa", 7, { text: { richText: [{ text: "asa@" }, { font: { bold: true }, text: "aik.se" }] }, hyperlink: "mailto:asa@aik.se" } as unknown as ExcelJS.CellHyperlinkValue]);
  blad.addRow(["Kim", { formula: "1/0", result: { error: "#DIV/0!" } }, { text: "kim@aik.se", hyperlink: "mailto:kim@aik.se" }]);
  const svar = await textUrListfil("laget.xlsx", Buffer.from(await bok.xlsx.writeBuffer()));
  assert.ok("text" in svar, JSON.stringify(svar));
  assert.match(svar.text, /Åsa.*7.*asa@aik\.se/);
  assert.match(svar.text, /Kim.*kim@aik\.se/);
  assert.doesNotMatch(svar.text, /object/);
});

test("en fil som packas upp för stor nekas innan den läses, och ett kalkylark som inte går att läsa får sitt besked", { timeout: 60_000 }, async () => {
  const bomb = await ark(rad(1, "Namn"), { "xl/media/fyllnad.xml": "0".repeat(21_000_000) });
  assert.ok(bomb.length < 100_000);
  const { svar, tid } = await mat(() => textUrListfil("laget.xlsx", bomb));
  assert.deepEqual(svar, { fel: "Filen innehåller för mycket. Spara bara listan i en egen fil." });
  assert.ok(tid < 20, `det tog ${tid.toFixed(1)} s`);
  const trasig = await JSZip.loadAsync(await ark(rad(1, "Namn")));
  trasig.file("xl/worksheets/sheet1.xml", "<worksheet><sheetData><row");
  const data = await trasig.generateAsync({ type: "nodebuffer" });
  assert.deepEqual(await textUrListfil("laget.xlsx", data), { fel: "Filen går inte att läsa." });
  await assert.rejects(lasTabell(data), (e) => e instanceof TabellFel && /går inte att läsa/.test(e.message));
});

/** Skriver om den uppackade storleken i zip-filens innehållsförteckning, som en fil som ljuger om sin storlek. */
function ljug(b: Buffer, namn: string, storlek: number): Buffer {
  const ut = Buffer.from(b);
  for (let i = ut.indexOf("PK\x01\x02", 0, "latin1"); i >= 0; i = ut.indexOf("PK\x01\x02", i + 4, "latin1")) if (ut.subarray(i + 46, i + 46 + ut.readUInt16LE(i + 28)).toString() === namn) ut.writeUInt32LE(storlek, i + 24);
  return ut;
}

test("en fil som ljuger om sin uppackade storlek avbryts också", { timeout: 60_000 }, async () => {
  const bomb = ljug(await ark(rad(1, "Namn"), { "xl/media/fyllnad.xml": "0".repeat(21_000_000) }), "xl/media/fyllnad.xml", 1000);
  assert.deepEqual(await textUrListfil("laget.xlsx", bomb), { fel: "Filen innehåller för mycket. Spara bara listan i en egen fil." });
  // Försäljningen har sitt eget, högre tak: samma fil går igenom, och en som uppger 251 MB packas inte ens upp.
  assert.deepEqual(await lasTabell(await ark(rad(1, "Namn"), { "xl/media/fyllnad.xml": "0".repeat(21_000_000) })), [["Namn"]]);
  const stor = ljug(await ark(rad(1, "Namn"), { "xl/media/fyllnad.xml": "0" }), "xl/media/fyllnad.xml", 251_000_000);
  await assert.rejects(lasTabell(stor), (e) => e instanceof TabellFel && /för stor/.test(e.message));
});

test("en lång text som visas i tusentals celler stannar i läsningen", { timeout: 60_000 }, async () => {
  const celler = (nr: number) => `<row r="${nr}">${Array.from({ length: 20 }, (_, i) => `<c r="${String.fromCharCode(65 + i)}${nr}" t="s"><v>0</v></c>`).join("")}</row>`;
  const fil = await ark(Array.from({ length: 501 }, (_, i) => celler(i + 1)).join(""), { "xl/sharedStrings.xml": `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>${"a".repeat(100_000)}</t></si></sst>` });
  assert.ok(fil.length < 100_000);
  const { svar, stopp } = await mat(() => textUrListfil("laget.xlsx", fil));
  assert.deepEqual(svar, { fel: "Filen innehåller för mycket. Spara bara listan i en egen fil." });
  assert.ok(stopp < 3, `servern stod still ${stopp.toFixed(1)} s`);
});

test("en läsning som får slut på minnet stoppar bara sig själv", { timeout: 60_000 }, async () => {
  // Rullistor i hela arket: exceljs gjorde en post per cell, och då stannade hela servern.
  const rullista = await ark(rad(1, "Namn", "Storlek"), {}, `<dataValidations count="1"><dataValidation type="list" sqref="A1:XFD1048576"><formula1>"S,M,L"</formula1></dataValidation></dataValidations>`);
  assert.deepEqual(await textUrListfil("laget.xlsx", rullista), { text: "Namn\tStorlek" });
  const sammanslagen = await ark(rad(1, "Namn"), {}, `<mergeCells count="1"><mergeCell ref="A1:XFD1048576"/></mergeCells>`);
  assert.equal(await lasKalkylark(sammanslagen, { tak: 1_000_000, minneMb: 64, sekunder: 50, rader: 501, kolumner: 20, lista: true }), "stor");
  assert.deepEqual(await textUrListfil("laget.xlsx", await ark(rad(1, "Namn"))), { text: "Namn" }, "nästa fil går att läsa");
});

test("största filen med lagets lista är den som når fram till servern", async () => {
  assert.deepEqual(await textUrListfil("laget.csv", Buffer.alloc(1_000_001, "a")), { fel: "Filen är för stor – max 1 MB." });
  assert.ok("text" in (await textUrListfil("laget.csv", Buffer.alloc(1_000_000, "a"))));
});
