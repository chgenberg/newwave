import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import ExcelJS from "exceljs";
import { dashboard, forandring, forePeriod, svenskMidnatt } from "@/lib/oversikt/dashboard";
import { oversiktExcel } from "@/lib/oversikt/excel";
import { klubbrader } from "@/lib/oversikt/klubbar";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas } from "./hjalp";

/** Dashboardens siffror (krav 13): perioden, jämförelsen, filtren, bolagen och exporten. Alla belopp är exklusive moms. */

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, orders, order_lines, production_jobs, order_events, hub_outbox CASCADE");
});
after(stang);

const D = (s: string) => new Date(`${s}T12:00:00Z`);
const PERIOD = { fran: svenskMidnatt("2026-12-01"), till: svenskMidnatt("2026-12-08") };
let n = 0;

async function produkt(bolag: string, klubb: string, sku: string, namn: string, kind: "plagg" | "halsduk" = "plagg") {
  const d = await insertDesign({ name: `D${++n}`, source: { type: "ordmall", template: "kapsel" }, companyId: bolag });
  const [p] = await upsertClubProducts([{ designId: d.id, clubId: klubb, sku, kind, title: namn, priceSek: 299, mockupUrl: "", spec: { club: { id: klubb, name: klubb.toUpperCase() }, product: { name: namn } }, status: "publicerad" }]);
  return p;
}

async function order(bolag: string, klubb: string, nar: Date, rader: { p: { id: string; sku: string; title: string; kind: string }; qty: number; pris: number }[], status = "mottagen") {
  const id = `o${++n}`;
  const total = rader.reduce((s, r) => s + r.qty * r.pris, 0);
  await query("INSERT INTO orders (id, number, club_id, customer, total_sek, status, token, company_id, created_at) VALUES ($1, $2, $3, '{}', $4, $5, 't', $6, $7)", [id, `N${n}`, klubb, total, status, bolag, nar]);
  for (const [i, r] of rader.entries())
    await query("INSERT INTO order_lines (id, order_id, pos, club_product_id, sku, kind, title, qty, unit_sek) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)", [`${id}-${i}`, id, i, r.p.id, r.p.sku, r.p.kind, r.p.title, r.qty, r.pris]);
}

test("nyckeltalen för perioden och perioden innan, utan avbrutna ordrar", async () => {
  const tee = await produkt("craft", "aik", "TEE", "T-shirt");
  const keps = await produkt("craft", "aik", "CAP", "Keps");
  await produkt("craft", "bik", "TEE", "T-shirt");
  await order("craft", "aik", D("2026-12-02"), [{ p: tee, qty: 2, pris: 299 }, { p: keps, qty: 1, pris: 249 }]);
  await order("craft", "aik", D("2026-12-05"), [{ p: tee, qty: 1, pris: 299 }]);
  await order("craft", "aik", D("2026-12-06"), [{ p: tee, qty: 5, pris: 299 }], "avbruten");
  await order("craft", "aik", D("2026-11-28"), [{ p: tee, qty: 1, pris: 299 }]);
  const d = await dashboard({ bolag: "craft", period: PERIOD });
  // 1 146 kr i shoppen med moms är 916,80 utan.
  assert.deepEqual(d.nu, { ordrar: 2, forsaljning: 916.8, antal: 4, snittorder: 458, klubbarMedOrder: 1, utanPris: 0 });
  assert.deepEqual(d.shop, { klubbar: 2, publicerade: 3, vantar: 0 });
  assert.equal(d.fore.ordrar, 1);
  assert.equal(d.fore.forsaljning, 239.2);
  assert.equal(d.steg, "dag");
  assert.equal(d.serie.length, 7);
  assert.equal(d.serie.find((s) => s.fran === svenskMidnatt("2026-12-02").toISOString())?.forsaljning, 677.6);
  assert.deepEqual(d.produkter.map((p) => [p.sku, p.antal, p.kategori, p.fore.antal]), [["TEE", 3, "textil", 1], ["CAP", 1, "kepsar", 0]]);
  assert.deepEqual(d.klubbar.map((k) => [k.clubId, k.namn, k.ordrar]), [["aik", "AIK", 2]]);
  // BIK har en shop men inga ordrar: den står med i listan över klubbarna, med noll.
  assert.deepEqual((await klubbrader({ bolag: "craft", period: PERIOD }, d)).map((k) => [k.namn, k.ordrar, k.publicerade]), [["AIK", 2, 2], ["BIK", 0, 1]]);
  assert.equal(forandring(d.nu.forsaljning, d.fore.forsaljning)?.toFixed(3), "2.833");
  assert.deepEqual([forandring(5, 0), forandring(100, -100), forandring(null, 5), forandring(0, 10)], [null, null, null, -1], "fler returer än köp går inte att jämföra med");
});

test("filtren: klubb, kategori och artikel", async () => {
  const tee = await produkt("craft", "aik", "TEE", "T-shirt");
  const halsduk = await produkt("craft", "bik", "klubbhalsduk", "BIK Halsduk", "halsduk");
  await order("craft", "aik", D("2026-12-02"), [{ p: tee, qty: 2, pris: 299 }]);
  await order("craft", "bik", D("2026-12-03"), [{ p: halsduk, qty: 1, pris: 399 }]);
  assert.equal((await dashboard({ bolag: "craft", period: PERIOD, klubbar: ["bik"] })).nu.forsaljning, 319.2);
  assert.equal((await dashboard({ bolag: "craft", period: PERIOD, kategori: "halsdukar" })).nu.ordrar, 1);
  assert.equal((await dashboard({ bolag: "craft", period: PERIOD, kategori: "textil" })).nu.forsaljning, 478.4);
  assert.equal((await dashboard({ bolag: "craft", period: PERIOD, sku: "TEE" })).nu.antal, 2);
});

test("bolagen ser bara sina ordrar", async () => {
  const c = await produkt("craft", "aik", "TEE", "T-shirt");
  const m = await produkt("merch-mechanics", "aik", "TEE", "T-shirt");
  await order("craft", "aik", D("2026-12-02"), [{ p: c, qty: 1, pris: 100 }]);
  await order("merch-mechanics", "aik", D("2026-12-02"), [{ p: m, qty: 1, pris: 900 }]);
  assert.equal((await dashboard({ bolag: "craft", period: PERIOD })).nu.forsaljning, 80);
  assert.equal((await dashboard({ bolag: "merch-mechanics", period: PERIOD })).nu.forsaljning, 720);
});

test("perioden innan är lika lång; långa perioder går per vecka", async () => {
  assert.deepEqual(forePeriod(PERIOD), { fran: svenskMidnatt("2026-11-24"), till: PERIOD.fran });
  assert.equal(svenskMidnatt("2026-12-01").toISOString(), "2026-11-30T23:00:00.000Z");
  assert.equal(svenskMidnatt("2026-07-01").toISOString(), "2026-06-30T22:00:00.000Z");
  const ar = await dashboard({ bolag: "craft", period: { fran: new Date("2026-01-01T00:00:00Z"), till: new Date("2027-01-01T00:00:00Z") } });
  assert.equal(ar.steg, "vecka");
  assert.ok(ar.serie.length >= 52 && ar.serie.length <= 54);
});

test("Excel: flikarna och orderraderna", async () => {
  const tee = await produkt("craft", "aik", "TEE", "T-shirt");
  await order("craft", "aik", D("2026-12-02"), [{ p: tee, qty: 2, pris: 299 }]);
  const f = { bolag: "craft", period: PERIOD };
  const bok = new ExcelJS.Workbook();
  await bok.xlsx.load(await oversiktExcel("oversikt", f, "Craft · 1–7 dec 2026").arrayBuffer());
  assert.deepEqual(bok.worksheets.map((w) => w.name), ["Nyckeltal", "Per dag", "Artiklar", "Klubbar", "Möjligheter", "Orderrader"]);
  const nyckeltal = bok.getWorksheet("Nyckeltal")!;
  assert.equal(nyckeltal.getRow(2).getCell(1).value, "Försäljning exkl. moms");
  assert.equal(nyckeltal.getRow(2).getCell(2).value, 478.4);
  const rader = bok.getWorksheet("Orderrader")!;
  assert.equal(rader.rowCount, 2);
  assert.equal(rader.getRow(2).getCell(4).value, "AIK");
  assert.equal(rader.getRow(2).getCell(11).value, 478.4);
});
