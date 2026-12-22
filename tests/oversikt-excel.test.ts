import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import ExcelJS from "exceljs";
import { GET as filen } from "@/app/api/v1/craft/oversikt/excel/route";
import { excelStrom } from "@/lib/oversikt/bok";
import { stang, testdatabas, tomKonton } from "./hjalp";
import { inloggadSom } from "./konton";
import { bestallning, produkt, shoporder, tomForsaljning } from "./saljdata";

/** Excel-filerna (krav U2 13.5): samma urval som listan på skärmen, rubriken säger vad som gäller, och en avbruten nedladdning slutar läsa. */

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await tomForsaljning();
});
after(stang);

const nyss = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
async function blad(vag: string, cookie: string) {
  const r = await filen(new Request(`http://localhost/api/v1/craft/oversikt/excel?${vag}`, { headers: { cookie } }));
  assert.equal(r.status, 200);
  const b = new ExcelJS.Workbook();
  await b.xlsx.load(await r.arrayBuffer());
  const rader: string[][] = [];
  b.worksheets[0].eachRow((x) => rader.push((x.values as unknown[]).slice(1).map((v) => String(v ?? ""))));
  return rader;
}
/** Kolumnen med rubriken, utan raderna längst ner, och raden med filtret i ord. */
const kolumn = (r: string[][], rubrik: string) => r.slice(1).filter((x) => x.length > 1).map((x) => x[r[0].indexOf(rubrik)]);
const texten = (r: string[][]) => r.filter((x) => x.length === 1).map((x) => x[0]).join("\n").replace(/\s/g, " ");

test("shopplistans fil följer klubbarna, artikeln, läget och sökningen; klubbarnas och artiklarnas fil följer sökningen", async () => {
  const [a, b] = [await produkt("aik", "A1", "T-shirt"), await produkt("bik", "A1", "T-shirt")];
  await produkt("aik", "A2", "Keps");
  await produkt("cik", "A1", "T-shirt", { status: "utkast" });
  await shoporder("aik", nyss, [{ p: a, qty: 1, pris: 250 }]);
  await bestallning("bik", nyss, [{ p: b, qty: 2, pris: 100 }]);
  const cookie = await inloggadSom("admin");
  const klubbar = async (vag: string) => kolumn(await blad(`vad=produkter&${vag}`, cookie), "Klubb").sort();
  assert.deepEqual(await klubbar(""), ["AIK", "AIK", "BIK", "CIK"]);
  assert.deepEqual(await klubbar("klubb=aik,cik"), ["AIK", "AIK", "CIK"]);
  assert.deepEqual(await klubbar("artikel=A1"), ["AIK", "BIK", "CIK"]);
  assert.deepEqual(await klubbar("artikel=A1&lage=publicerad"), ["AIK", "BIK"]);
  assert.deepEqual(await klubbar("q=bik"), ["BIK"]);
  assert.deepEqual(kolumn(await blad("vad=klubbar", cookie), "Klubb").sort(), ["AIK", "BIK"]);
  assert.deepEqual(kolumn(await blad("vad=klubbar&q=bik", cookie), "Klubb"), ["BIK"]);
  assert.deepEqual(kolumn(await blad("vad=artiklar&q=keps", cookie), "Artikelnr"), []);
});

test("raden med filtret säger bara det som gäller filen", async () => {
  await produkt("aik", "A1", "T-shirt");
  const cookie = await inloggadSom("admin");
  const q = "kalla=inlast&artikel=A1&kategori=textil";
  assert.match(texten(await blad(`vad=klubbar&${q}`, cookie)), /30 dagar.*Textil · A1 · Inläst/);
  const produkter = texten(await blad(`vad=produkter&lage=publicerad&${q}`, cookie));
  assert.match(produkter, /Craft · Textil · A1 · Publicerad/);
  assert.doesNotMatch(produkter, /dagar|Inläst/, "shopparna är som de är nu, oavsett period och källa");
  const mojliga = texten(await blad(`vad=mojligheter&${q}`, cookie)).split("Så är det räknat")[0];
  assert.match(mojliga, /30 dagar.*Textil/);
  assert.doesNotMatch(mojliga, /A1|Inläst/);
});

test("stängs nedladdningen slutar läsningen, och ett fel mitt i ger ingen fil som ser hel ut", async () => {
  let lasta = 0;
  const rader = async function* (fel = false) {
    for (let i = 0; i < 300_000; i++) {
      if (i % 1000 === 0) await new Promise((k) => setImmediate(k));
      if (fel && i === 20_000) throw new Error("databasen svarar inte");
      lasta++;
      yield { text: `${i} ${Math.random()}` };
    }
  };
  const strom = (fel?: boolean) => excelStrom("x.xlsx", true, (b) => b.blad("Rader", [{ rubrik: "Text", bredd: 20, varde: (r: { text: string }) => r.text }], rader(fel)));
  const las = strom().body!.getReader();
  await las.read();
  await las.cancel();
  await new Promise((k) => setTimeout(k, 300));
  const vid = lasta;
  await new Promise((k) => setTimeout(k, 500));
  assert.equal(lasta, vid, "inget läses efter att mottagaren gått");
  assert.ok(vid < 300_000);
  await assert.rejects(strom(true).arrayBuffer());
});
