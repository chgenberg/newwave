import "./egendata";
import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { radera, raderingsplan } from "@/lib/radering";
import { stang, testdatabas } from "./hjalp";

/** Radering (5.3.8): torrkörningen, det som står kvar (i order, hos New Wave) och loggen. */

before(async () => {
  await testdatabas();
  // Utkastens, fotografiernas och New Waves tabeller skapas av sina egna moduler vid första frågan.
  const [innehall, stil] = [await import("@/lib/poc/content"), await import("@/lib/nwg/stil")];
  await innehall.modelCosts();
  await stil.stil("finns-inte");
});
beforeEach(async () => {
  await query("TRUNCATE design_events, designs, club_products, orders, order_lines, poc_content_drafts, poc_scene_photos, nwg_styles CASCADE");
});
after(stang);

async function produkt(id: string, designId: string, club = "aik") {
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ($1, $2, $3, $1, 'plagg', 'T-shirt', 0, '{}', 'publicerad')", [id, designId, club]);
}

test("en design: torrkörningen ändrar inget, produkter i order och hos New Wave står kvar", async () => {
  const d = await insertDesign({ name: "Hjälmen", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  for (const id of ["fri", "iorder", "hosnw"]) await produkt(id, d.id);
  await query("INSERT INTO orders (id, number, club_id, customer, total_sek, status, token, company_id) VALUES ('o1', 'IS-1', 'aik', '{}', 0, 'mottagen', 't', 'craft')");
  await query("INSERT INTO order_lines (id, order_id, pos, club_product_id, sku, kind, title, qty, unit_sek) VALUES ('l1', 'o1', 0, 'iorder', 'X', 'plagg', 'T', 1, 0)");
  await query("INSERT INTO nwg_styles (club_product_id, referens, produktnummer, club_id, design_id, status, sent_at) VALUES ('hosnw', 'r', 'p', 'aik', $1, 'skickad', now())", [d.id]);
  await query("INSERT INTO poc_content_drafts (id, design_id, design_name, club_id, club_name, shop_url, products, texts, mail) VALUES ('u1', $1, 'Hjälmen', 'aik', 'AIK', 'x', '[]', '{}', '{}')", [d.id]);
  await query("INSERT INTO poc_scene_photos (club_product_id, club_id, design_id, url, season, place, model) VALUES ('fri', 'aik', $1, '/api/v1/files/00000000-0000-0000-0000-000000000000.jpg', '', '', 'm')", [d.id]);

  const plan = await raderingsplan("craft", { typ: "design", designId: d.id });
  assert.deepEqual(plan, { produkter: 1, utkast: 1, bilder: 1, design: false, kvar: { iOrder: 1, hosNewWave: 1 } });
  assert.equal((await query("SELECT id FROM club_products")).length, 3, "torrkörningen ändrar inget");
  await assert.rejects(raderingsplan("merch-mechanics", { typ: "design", designId: d.id }), /finns inte/);

  await radera("craft", { typ: "design", designId: d.id }, { id: "u", namn: "Anna" });
  assert.deepEqual((await query<{ id: string }>("SELECT id FROM club_products ORDER BY id")).map((r) => r.id), ["hosnw", "iorder"]);
  assert.equal((await query("SELECT 1 FROM poc_content_drafts")).length, 0);
  assert.equal((await query("SELECT 1 FROM poc_scene_photos")).length, 0);
  assert.equal((await query("SELECT 1 FROM designs WHERE id = $1", [d.id])).length, 1, "designen står kvar när produkter står kvar");
  const [h] = await query<{ handelse: string; vem: string }>("SELECT handelse, vem FROM design_events WHERE handelse = 'raderad'");
  assert.deepEqual([h.handelse, h.vem], ["raderad", "Anna"]);
});

test("en design utan order raderas helt; en förenings material tas bort i alla designer", async () => {
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const e = await insertDesign({ name: "B", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await produkt("a1", d.id, "aik");
  await produkt("b1", e.id, "aik");
  await produkt("b2", e.id, "hammarby");
  const plan = await radera("craft", { typ: "klubb", clubId: "aik" }, { id: "u", namn: "Anna" });
  assert.equal(plan.produkter, 2);
  assert.deepEqual((await query<{ id: string }>("SELECT id FROM club_products")).map((r) => r.id), ["b2"]);
  assert.equal((await radera("craft", { typ: "design", designId: d.id }, { id: "u", namn: "Anna" })).design, true);
  assert.equal((await query("SELECT 1 FROM designs WHERE id = $1", [d.id])).length, 0);
});
