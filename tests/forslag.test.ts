import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { sattPris } from "@/lib/b2b/order";
import { forslagetsRader, forslagslank, hamtaForslag, lasForslag, listaForslag, markeraVisat, skapaForslag } from "@/lib/forslag/forslag";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas } from "./hjalp";

/** Säljarens förslag (krav 14.3): bara klubbens sortiment, priserna när det visas, länken och klubbspärren. */

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, proposals, b2b_prices, b2b_settings CASCADE");
});
after(stang);

async function produkt(bolag: string, klubb: string, sku: string) {
  const d = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: bolag });
  const [p] = await upsertClubProducts([{ designId: d.id, clubId: klubb, sku, kind: "plagg", title: `Produkt ${sku}`, priceSek: 300, mockupUrl: "", spec: { club: { id: klubb, name: "AIK" } }, status: "publicerad" }]);
  return p;
}

test("förslaget tar bara med klubbens sortiment, och priserna räknas när det visas", async () => {
  const a = await produkt("craft", "aik", "A");
  const b = await produkt("craft", "bik", "B");
  const m = await produkt("merch-mechanics", "aik", "M");
  const f = await skapaForslag({ companyId: "craft", clubId: "aik", skapadAv: "s1", saljare: "Sara Säljare", rubrik: "Till AIK", meddelande: "Hej!", produkter: [a.id, b.id, m.id, a.id] });
  assert.deepEqual(f.produkter, [a.id]);
  assert.equal(f.clubName, "AIK");
  assert.equal((await forslagetsRader(f))[0].pris, 195);
  await sattPris("craft", "A", 150, 24);
  assert.deepEqual((await forslagetsRader(f)).map((r) => [r.pris, r.minQty]), [[150, 24]]);
  await assert.rejects(skapaForslag({ companyId: "craft", clubId: "aik", skapadAv: "s1", saljare: "S", rubrik: "", produkter: [b.id] }), /minst en produkt/);
});

test("länken, visningarna och listan med klubbspärren", async () => {
  const a = await produkt("craft", "aik", "A");
  const f = await skapaForslag({ companyId: "craft", clubId: "aik", skapadAv: "s1", saljare: "S", rubrik: "R", produkter: [a.id] });
  const { token, url } = forslagslank(f.id);
  assert.ok(url.endsWith(`/forslag/${token}`));
  assert.equal(lasForslag(token), f.id);
  assert.equal(lasForslag(token, Date.now() + 31 * 86_400_000), null);
  await markeraVisat(f.id);
  assert.equal((await hamtaForslag(f.id))?.visningar, 1);
  assert.equal((await listaForslag({ companyId: "craft", klubbar: ["bik"] })).length, 0);
  assert.equal((await listaForslag({ companyId: "craft", klubbar: ["aik"] })).length, 1);
  assert.equal((await listaForslag({ companyId: "merch-mechanics" })).length, 0);
});
