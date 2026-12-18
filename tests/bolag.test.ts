import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { tillatnaKlubbar, sattKlubbar } from "@/lib/konto/repo";
import { query } from "@/lib/poc/db";
import { cancelOrder, PocError, resendToHub } from "@/lib/poc/orders";
import { purgeCustomer } from "@/lib/poc/privacy";
import { designensBolag, designUsage, getClubProduct, getDesign, getOrderView, insertDesign, listClubProducts, listDesigns, listOrders, setClubProducts, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas, tomKonton } from "./hjalp";

/**
 * Bolagen ser bara sina egna designer, klubbprodukter och ordrar. Systemet (null) ser alla. Provas direkt mot
 * databasen, med en design och en produkt i varje bolag för samma klubb.
 */

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, orders, order_lines, production_jobs, order_events, hub_outbox CASCADE");
});
after(stang);

const produkt = (designId: string, clubId: string) => ({ designId, clubId, sku: "NW-TEST", kind: "plagg" as const, title: "Testtröja", priceSek: 299, mockupUrl: "", spec: {} });

async function tvaBolag() {
  const craft = await insertDesign({ name: "Craft-design", source: { type: "ordmall", template: "stadion" }, companyId: "craft" });
  const mm = await insertDesign({ name: "MM-design", source: { type: "ordmall", template: "kapsel" }, companyId: "merch-mechanics" });
  const [pc] = await upsertClubProducts([{ ...produkt(craft.id, "aik-friidrott"), status: "publicerad" }]);
  const [pm] = await upsertClubProducts([{ ...produkt(mm.id, "aik-friidrott"), status: "publicerad" }]);
  return { craft, mm, pc, pm };
}

async function order(companyId: string, number: string) {
  const id = `ord-${number}`;
  await query(
    `INSERT INTO orders (id, number, channel, club_id, customer, total_sek, status, token, company_id) VALUES ($1, $2, 'intersport', 'aik-friidrott', '{}', 299, 'mottagen', 'nyckel', $3)`,
    [id, number, companyId],
  );
  return id;
}

test("designer: bolaget ser bara sina, systemet ser alla", async () => {
  const { craft, mm } = await tvaBolag();
  assert.deepEqual(
    (await listDesigns("craft")).map((d) => d.name),
    ["Craft-design"],
  );
  assert.deepEqual(
    (await listDesigns("merch-mechanics")).map((d) => d.name),
    ["MM-design"],
  );
  assert.equal((await listDesigns(null)).length, 2);
  assert.equal(await getDesign(mm.id, "craft"), null);
  assert.equal((await getDesign(mm.id, "merch-mechanics"))?.id, mm.id);
  assert.equal((await getDesign(craft.id, null))?.id, craft.id);
  assert.equal(await designensBolag(mm.id), "merch-mechanics");
});

test("klubbprodukter följer sin designs bolag", async () => {
  const { pc, pm } = await tvaBolag();
  assert.deepEqual(
    (await listClubProducts({ clubId: "aik-friidrott", bolag: "craft" })).map((p) => p.id),
    [pc.id],
  );
  assert.deepEqual(
    (await listClubProducts({ ids: [pc.id, pm.id], bolag: "merch-mechanics" })).map((p) => p.id),
    [pm.id],
  );
  assert.equal((await listClubProducts({ ids: [pc.id, pm.id], bolag: null })).length, 2);
  assert.equal(await getClubProduct(pm.id, "craft"), null);
  assert.equal((await getClubProduct(pm.id, null))?.id, pm.id);
});

test("ett bolag kan inte ändra eller ta bort det andra bolagets produkter", async () => {
  const { mm, pm } = await tvaBolag();
  assert.deepEqual(await setClubProducts({ ids: [pm.id], bolag: "craft" }, { status: "borttagen" }), []);
  assert.deepEqual(await setClubProducts({ designId: mm.id, bolag: "craft" }, { priceSek: 1 }), []);
  assert.equal((await getClubProduct(pm.id, null))?.status, "publicerad");
  const [andrad] = await setClubProducts({ ids: [pm.id], bolag: "merch-mechanics" }, { status: "borttagen" });
  assert.equal(andrad.status, "borttagen");
});

test("användningen räknas per bolag", async () => {
  const { craft, mm } = await tvaBolag();
  const c = await designUsage("craft");
  assert.deepEqual(Object.keys(c), [craft.id]);
  assert.deepEqual(Object.keys(await designUsage("merch-mechanics")), [mm.id]);
});

test("ordrar: bolaget ser bara sina, på id och på ordernummer", async () => {
  const c = await order("craft", "IS-900001");
  const m = await order("merch-mechanics", "IS-900002");
  assert.deepEqual(
    (await listOrders({ bolag: "craft" })).map((o) => o.number),
    ["IS-900001"],
  );
  assert.deepEqual(
    (await listOrders({ bolag: "merch-mechanics" })).map((o) => o.number),
    ["IS-900002"],
  );
  assert.equal((await listOrders({ bolag: null })).length, 2);
  assert.equal(await getOrderView(m, "craft"), null);
  assert.equal(await getOrderView("IS-900002", "craft"), null);
  assert.equal((await getOrderView("IS-900001", "craft"))?.id, c);
});

test("ett bolag kan inte avboka eller skicka om det andra bolagets order", async () => {
  await order("merch-mechanics", "IS-900003");
  await assert.rejects(cancelOrder("IS-900003", "craft", "test"), (e) => e instanceof PocError && e.status === 404);
  await assert.rejects(resendToHub("IS-900003", "craft"), (e) => e instanceof PocError && e.status === 404);
  assert.equal((await getOrderView("IS-900003", null))?.status, "mottagen");
});

test("ordrar från innan bolagen fick egna ordrar räknas till Craft", async () => {
  await query(`INSERT INTO orders (id, number, channel, club_id, customer, total_sek, status, token) VALUES ('ord-gammal', 'IS-900004', 'intersport', 'aik-friidrott', '{}', 1, 'mottagen', 'x')`);
  assert.equal((await getOrderView("IS-900004", "craft"))?.id, "ord-gammal");
});

test("klubbar per bolag: utan lista alla klubbar, med lista bara bolagets", async () => {
  assert.deepEqual(await tillatnaKlubbar("craft", ["a", "b"]), ["a", "b"]);
  await sattKlubbar("craft", ["b", "c"]);
  assert.deepEqual(await tillatnaKlubbar("craft", ["a", "b"]), ["b"]);
  assert.deepEqual(await tillatnaKlubbar("merch-mechanics", ["a", "b"]), ["a", "b"]);
});

test("kundens begäran om rensning når bara bolagets ordrar; schemat når alla", async () => {
  for (const [bolag, nr] of [["craft", "9001"], ["merch-mechanics", "9002"]] as const) {
    await query(
      `INSERT INTO orders (id, number, channel, club_id, customer, total_sek, status, token, company_id)
       VALUES ($1, $2, 'intersport', 'aik-friidrott', '{"email":"kund@exempel.se","name":"Kund"}', 299, 'levererad', 'nyckel', $3)`,
      [`ord-${nr}`, nr, bolag],
    );
  }
  assert.deepEqual((await purgeCustomer("kund@exempel.se", { dryRun: true, bolag: "merch-mechanics" })).numbers, ["9002"]);
  assert.deepEqual((await purgeCustomer("KUND@exempel.se", { dryRun: true, bolag: "craft" })).numbers, ["9001"]);
  assert.equal((await purgeCustomer("kund@exempel.se", { dryRun: true })).orders, 2);
  const gjort = await purgeCustomer("kund@exempel.se", { bolag: "merch-mechanics" });
  assert.deepEqual(gjort.numbers, ["9002"]);
  const [kvar] = await query<{ email: string | null }>("SELECT customer->>'email' AS email FROM orders WHERE number = '9001'");
  assert.equal(kvar.email, "kund@exempel.se");
});
