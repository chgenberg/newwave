import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clubProductDrafts, pocClub, readSpec, type ScarfSpec, scarfPreview } from "@/lib/poc/build";
import { SCARF_SKU, sellable } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { createOrder } from "@/lib/poc/orders";
import { kanPersonifieras, personligForhandsbild, rensaPersonlig } from "@/lib/poc/personlig";
import { getOrderView, insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas } from "./hjalp";

/** Stick on demand (krav 12): namnet och numret på halsduken, kontrollen och en egen stickfil per namn. */

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, orders, order_lines, production_jobs, order_events, hub_outbox CASCADE");
});
after(stang);

const KLUBB = "aik-friidrott";

test("namnet och numret: versaler, bara bokstäver, högst tolv tecken, ett eller två siffror", () => {
  assert.deepEqual(rensaPersonlig({ namn: "  ella  ", nummer: "7" }), { namn: "ELLA", nummer: "7" });
  assert.deepEqual(rensaPersonlig({ namn: "Åsa-Lena" }), { namn: "ÅSA-LENA" });
  assert.match((rensaPersonlig({ namn: "E" }) as { fel: string }).fel, /minst två/);
  assert.match((rensaPersonlig({ namn: "MAXIMILIANUSSON" }) as { fel: string }).fel, /Högst 12/);
  assert.match((rensaPersonlig({ namn: "ELLA<3" }) as { fel: string }).fel, /bokstäver/);
  assert.match((rensaPersonlig({ namn: "ELLA", nummer: "123" }) as { fel: string }).fel, /två siffror/);
});

async function halsduk() {
  const d = await insertDesign({ name: "Klassisk", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const utkast = await clubProductDrafts(d, [KLUBB], [SCARF_SKU]);
  if (!utkast.length) return null;
  const [p] = await upsertClubProducts(utkast.map((u) => ({ ...u, status: "publicerad" as const })));
  return p;
}

test("ordern tar emot namnet efter stickeriets kontroll, och namnet ändrar stickningen", async (t) => {
  if (!sellable(SCARF_SKU) || !(await pocClub(KLUBB))) return t.skip("halsduken eller klubben finns inte här");
  const p = await halsduk();
  if (!p) return t.skip("halsduken gick inte att göra för klubben");
  assert.equal(kanPersonifieras(p), true);
  const kund = { name: "Kim", email: "kim@exempel.se" };
  await assert.rejects(createOrder({ clubId: KLUBB, customer: kund, lines: [{ clubProductId: p.id, qty: 1, personlig: { namn: "X" } }] }), (e: Error & { details?: { message: string }[]; issues?: { message: string }[] }) => /inte kan säljas/.test(e.message) && JSON.stringify(e).includes("minst två"));
  await assert.rejects(createOrder({ clubId: KLUBB, customer: kund, lines: [{ clubProductId: p.id, qty: 1, personlig: { namn: "ELLA", nummer: "123" } }] }), (e: Error) => JSON.stringify(e).includes("två siffror"));
  // Lagringen: orderraden bär namnet och numret.
  await query("INSERT INTO orders (id, number, club_id, customer, total_sek, status, token, company_id) VALUES ('o-p', 'IS-P1', $1, '{}', 399, 'mottagen', 't', 'craft')", [KLUBB]);
  await query("INSERT INTO order_lines (id, order_id, pos, club_product_id, sku, kind, title, qty, unit_sek, personlig) VALUES ('l-p', 'o-p', 0, $1, $2, 'halsduk', 'Halsduk', 1, 399, $3)", [p.id, p.sku, JSON.stringify({ namn: "ELLA", nummer: "7" })]);
  assert.deepEqual((await getOrderView("o-p", null))?.lines[0].personlig, { namn: "ELLA", nummer: "7" });
  // Samma stickning som stickfilen: namnet ändrar halsduken, och samma namn ger samma halsduk.
  const [med, utan, igen] = await Promise.all([personligForhandsbild(p, { namn: "ELLA", nummer: "7" }, 320), scarfPreview(readSpec(p.spec) as ScarfSpec, 320, 1), personligForhandsbild(p, { namn: "ELLA", nummer: "7" }, 320)]);
  assert.ok(med && utan && igen);
  assert.notEqual(Buffer.compare(med, utan), 0);
  assert.equal(Buffer.compare(med, igen), 0);
});
