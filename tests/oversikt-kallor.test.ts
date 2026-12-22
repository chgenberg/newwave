import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import ExcelJS from "exceljs";
import type { Insyn } from "@/lib/b2b/insyn";
import { KALLOR, type Urval } from "@/lib/forsaljning/rader";
import { dashboard, orderrader, ordrarna, svenskMidnatt } from "@/lib/oversikt/dashboard";
import { oversiktExcel, portalExcel } from "@/lib/oversikt/excel";
import { lasInFil } from "@/lib/forsaljning/inlasning";
import type { Saljrad } from "@/lib/forsaljning/tolka";
import { mojligheter } from "@/lib/oversikt/mojligheter";
import { klubbrader } from "@/lib/oversikt/klubbar";
import { shopOversikt } from "@/lib/oversikt/shoppar";
import { stang, testdatabas } from "./hjalp";
import { bestallning, produkt, shoporder, tomForsaljning } from "./saljdata";

/** Källorna bakom försäljningen (krav U2 13.1): shoppen och beställningarna tillsammans, rätt lägen, och samma siffror överallt. */

before(testdatabas);
beforeEach(tomForsaljning);
after(stang);

const PERIOD = { fran: svenskMidnatt("2026-12-01"), till: svenskMidnatt("2026-12-31") };
const siffror = async (u: Partial<Urval> = {}) => {
  const d = await dashboard({ bolag: "craft", period: PERIOD, ...u });
  return [d.nu.ordrar, d.nu.antal, d.nu.forsaljning];
};

test("beställningarna räknas ihop med shoppen, var för sig i källa, utan utkast, nekade och avbrutna", async () => {
  const tee = await produkt("aik", "3410010", "T-shirt");
  await shoporder("aik", "2026-12-02", [{ p: tee, qty: 1, pris: 250 }]);
  await bestallning("aik", "2026-12-03", [{ p: tee, qty: 10, pris: 100 }]);
  for (const status of ["att_godkanna", "skickad", "levererad"]) await bestallning("aik", "2026-12-04", [{ p: tee, qty: 1, pris: 100 }], { status });
  for (const status of ["utkast", "nekad", "avbruten"]) await bestallning("aik", "2026-12-04", [{ p: tee, qty: 1000, pris: 100 }], { status });
  const d = await dashboard({ bolag: "craft", period: PERIOD });
  assert.deepEqual([d.nu.ordrar, d.nu.antal, d.nu.forsaljning], [5, 14, 1500], "200 kr ur shoppen (utan moms) och 1 300 kr i beställningar");
  assert.deepEqual([d.perKalla.shop.forsaljning, d.perKalla.bestallning.forsaljning, d.perKalla.inlast.forsaljning], [200, 1300, 0]);
  assert.deepEqual([d.perKalla.shop.ordrar, d.perKalla.bestallning.ordrar], [1, 4]);
  assert.deepEqual(d.produkter.map((p) => [p.sku, p.antal, p.forsaljning]), [["3410010", 14, 1500]]);
  assert.deepEqual(d.klubbar.map((k) => [k.clubId, k.perKalla.shop?.antal, k.perKalla.bestallning?.antal]), [["aik", 1, 13]]);
});

test("varje källa för sig ger tillsammans hela summan", async () => {
  const tee = await produkt("aik", "3410010", "T-shirt");
  await shoporder("aik", "2026-12-02", [{ p: tee, qty: 3, pris: 250 }]);
  await bestallning("aik", "2026-12-03", [{ p: tee, qty: 10, pris: 100 }]);
  const per = await Promise.all(KALLOR.map((kalla) => siffror({ kalla })));
  assert.deepEqual(per, [[1, 3, 600], [1, 10, 1000], [0, 0, 0]]);
  assert.deepEqual(await siffror(), [2, 13, 1600]);
});

test("beställningen räknas den dag den bekräftades", async () => {
  const tee = await produkt("aik", "3410010", "T-shirt");
  await bestallning("aik", "2026-11-20", [{ p: tee, qty: 2, pris: 100 }], { bekraftad: "2026-12-01" });
  await bestallning("aik", "2026-12-20", [{ p: tee, qty: 5, pris: 100 }], { bekraftad: "2027-01-02" });
  assert.deepEqual(await siffror(), [1, 2, 200]);
});

test("en rad utan pris räknas i antal, men inte i belopp, och det står hur många", async () => {
  const [tee, keps] = [await produkt("aik", "3410010", "T-shirt"), await produkt("aik", "CAP", "Keps")];
  await bestallning("aik", "2026-12-03", [{ p: tee, qty: 4, pris: null }, { p: keps, qty: 1, pris: 80 }]);
  const d = await dashboard({ bolag: "craft", period: PERIOD });
  assert.deepEqual([d.nu.antal, d.nu.forsaljning, d.nu.utanPris], [5, 80, 4]);
  assert.deepEqual(d.produkter.map((p) => [p.sku, p.forsaljning, p.utanPris]), [["3410010", 0, 4], ["CAP", 80, 0]]);
});

test("publicerade artiklar är samma tal i översikten, på klubbens rad, i shopplistan och i Excel; det som väntar står för sig", async () => {
  for (const [klubb, sku, status, vantar] of [["aik", "A1", "publicerad", false], ["aik", "A2", "publicerad", false], ["aik", "A3", "publicerad", true], ["bik", "A1", "publicerad", false], ["bik", "A4", "utkast", false]] as const) await produkt(klubb, sku, "T-shirt", { status, vantar });
  const d = await dashboard({ bolag: "craft", period: PERIOD });
  assert.deepEqual(d.shop, { klubbar: 2, publicerade: 3, vantar: 1 });
  const klubbar = await klubbrader({ bolag: "craft", period: PERIOD }, d);
  assert.deepEqual(klubbar.map((k) => [k.clubId, k.publicerade, k.vantar]), [["aik", 2, 1], ["bik", 1, 0]]);
  const lista = await shopOversikt({ bolag: "craft" });
  assert.deepEqual([lista.perLage.publicerad, lista.perLage.godkänd, lista.klubbarMedShop], [3, 1, 2]);
  const bok = new ExcelJS.Workbook();
  await bok.xlsx.load(await oversiktExcel("oversikt", { bolag: "craft", period: PERIOD }, "").arrayBuffer());
  const varde = (namn: string) => {
    let v: unknown;
    bok.getWorksheet("Nyckeltal")!.eachRow((r) => String(r.getCell(1).value).startsWith(namn) && (v = r.getCell(2).value));
    return v;
  };
  assert.deepEqual([varde("Publicerade"), varde("Väntar")], [3, 1]);
});

test("en klubb med fler returer än köp drar ner siffrorna men stoppar varken översikten eller möjligheterna", async () => {
  const [a, b] = [await produkt("aik", "3410010", "T-shirt"), await produkt("bik", "3410010", "T-shirt")];
  await shoporder("bik", "2026-12-02", [{ p: b, qty: 3, pris: 250 }]);
  const retur: Saljrad = { radnr: 1, dag: "2026-12-03", ordernr: "R-1", klubb: "aik", artikel: a.sku, titel: "T-shirt", storlek: null, farg: null, antal: -5, belopp: -500, avbruten: false };
  await lasInFil("craft", { namn: "returer.csv", av: null }, [retur], [], false);
  assert.deepEqual(await siffror(), [1, -2, 100]);
  assert.deepEqual(await siffror({ klubbar: ["aik"] }), [0, -5, -500], "en retur är ingen order");
  assert.ok(Array.isArray(await mojligheter({ bolag: "craft", period: PERIOD })));
});

const insyn = (roll: Insyn["roll"], o: Partial<Insyn> = {}): Insyn => ({ klubbar: ["aik"], userId: `usr-${roll}`, kundId: null, roll, ...o });

test("portalen: säljaren sina klubbar, klubben utan partnernas, partnern bara sina egna", async () => {
  const [tee, annan] = [await produkt("aik", "3410010", "T-shirt"), await produkt("bik", "3410010", "T-shirt")];
  await shoporder("aik", "2026-12-02", [{ p: tee, qty: 1, pris: 250 }]);
  await shoporder("bik", "2026-12-02", [{ p: annan, qty: 100, pris: 250 }]);
  await bestallning("bik", "2026-12-02", [{ p: annan, qty: 100, pris: 100 }]);
  await bestallning("aik", "2026-12-03", [{ p: tee, qty: 10, pris: 100 }], { kanal: "partner", av: "usr-partner", kund: "kund-1" });
  await bestallning("aik", "2026-12-03", [{ p: tee, qty: 20, pris: 100 }], { kanal: "partner", av: "usr-annan-partner", kund: "kund-2" });
  await bestallning("aik", "2026-12-03", [{ p: tee, qty: 40, pris: 100 }], { kanal: "klubb", av: "usr-klubb" });
  assert.deepEqual(await siffror({ insyn: insyn("saljare") }), [4, 71, 7200]);
  assert.deepEqual(await siffror({ insyn: insyn("klubb") }), [2, 41, 4200], "shoppen och klubbens egen beställning");
  assert.deepEqual(await siffror({ insyn: insyn("partner", { kundId: "kund-1" }) }), [1, 10, 1000]);
  assert.deepEqual(await siffror({ insyn: insyn("partner", { kundId: "kund-1" }), kalla: "shop" }), [0, 0, 0]);
  // En klubb utanför insynen ger ingenting, varken i siffrorna, raderna, ordrarna, listan eller shoppen.
  for (const roll of ["saljare", "klubb", "partner"] as const) {
    const f = { bolag: "craft", period: PERIOD, insyn: insyn(roll, { kundId: "kund-1" }), klubbar: ["bik"] };
    const d = await dashboard(f);
    assert.deepEqual([d.nu.antal, d.produkter.length, d.klubbar.length, d.shop.publicerade], [0, 0, 0, 0]);
    assert.deepEqual([(await orderrader(f, { limit: 10 })).length, (await ordrarna(f)).totalt, (await klubbrader(f)).length], [0, 0, 0]);
  }
  assert.deepEqual((await klubbrader({ bolag: "craft", period: PERIOD, insyn: insyn("saljare") })).map((k) => k.clubId), ["aik"]);
});

test("den som inte får se priser får inga belopp från servern, varken på sidan eller i filen", async () => {
  const tee = await produkt("aik", "3410010", "T-shirt");
  await bestallning("aik", "2026-12-03", [{ p: tee, qty: 7, pris: 123 }]);
  const f = { bolag: "craft", period: PERIOD, belopp: false, insyn: insyn("saljare") };
  assert.ok(!/123|861/.test(JSON.stringify([await dashboard(f), await orderrader(f, { limit: 10 }), await ordrarna(f), await klubbrader(f)]).replace(/"(datum|senast|fran|id)":"[^"]*"/g, "")));
  const bok = new ExcelJS.Workbook();
  await bok.xlsx.load(await portalExcel(f, "").arrayBuffer());
  assert.deepEqual(bok.worksheets.map((w) => w.name), ["Nyckeltal", "Per dag", "Artiklar", "Klubbar", "Orderrader"]);
  for (const ark of bok.worksheets)
    ark.eachRow((r) =>
      r.eachCell((c) => {
        assert.ok(![123, 861].includes(c.value as number), `${ark.name} ${c.address}`);
        if (r.number === 1) assert.ok(!/försäljning|belopp|kr\b|pris/i.test(String(c.value)), String(c.value));
      }),
    );
});

test("ordrarna och Excel-raderna stämmer med nyckeltalen, också när raderna läses i delar", async () => {
  const [tee, keps] = [await produkt("aik", "3410010", "T-shirt"), await produkt("aik", "CAP", "Keps")];
  for (let i = 1; i <= 9; i++) await shoporder("aik", `2026-12-0${i}`, [{ p: tee, qty: i, pris: 250 }, { p: keps, qty: 1, pris: 125 }]);
  const f = { bolag: "craft", period: PERIOD };
  const d = await dashboard(f);
  const { allaRader } = await import("@/lib/oversikt/excel");
  let [antal, belopp, rader] = [0, 0, 0];
  for await (const r of allaRader(f, new Map(), 4)) (rader++, (antal += r.antal), (belopp += r.belopp ?? 0));
  assert.deepEqual([rader, antal, belopp], [18, d.nu.antal, d.nu.forsaljning]);
  const o = await ordrarna(f, 100);
  assert.deepEqual([o.totalt, o.ordrar.reduce((s, x) => s + (x.forsaljning ?? 0), 0)], [d.nu.ordrar, d.nu.forsaljning]);
  assert.equal(d.serie.reduce((s, x) => s + x.antal, 0), d.nu.antal);
});
