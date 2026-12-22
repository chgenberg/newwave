import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { sparaKundprislista } from "@/lib/b2b/kundpris";
import { sattPris } from "@/lib/b2b/order";
import { forslagetsRader, forslagetsUnderlag, forslagslank, hamtaForslag, lasForslag, listaForslag, markeraVisat, skapaForslag } from "@/lib/forslag/forslag";
import { sparaKund } from "@/lib/konto/kund";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas } from "./hjalp";

/** Säljarens förslag (krav 14.3): bara klubbens sortiment, priserna när det visas, länken och klubbspärren. */

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, proposals, b2b_prices, b2b_settings, b2b_price_lists, kunder CASCADE");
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
  assert.equal((await forslagetsRader(f))[0].pris, 156);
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
  const antal = async (roll: "saljare" | "partner", userId: string, klubb: string, kundId: string | null = null) => (await listaForslag({ companyId: "craft", insyn: { roll, userId, klubbar: [klubb], kundId } })).length;
  assert.equal(await antal("saljare", "s1", "bik"), 0);
  assert.equal(await antal("saljare", "s2", "aik"), 1, "säljaren ser klubbens förslag");
  assert.equal(await antal("partner", "s2", "aik"), 0, "en annan partner ser dem inte");
  assert.equal(await antal("partner", "s1", "aik"), 1);
  assert.equal((await listaForslag({ companyId: "craft" })).length, 1);
  assert.equal((await listaForslag({ companyId: "merch-mechanics" })).length, 0);
});

test("ett förslag utan priser visar inga, och partnerns egna priser läcker aldrig", async () => {
  const a = await produkt("craft", "aik", "A");
  const { id: kundId } = (await sparaKund({ companyId: "craft", typ: "partner", namn: "Partner AB", klubbar: ["aik"], av: "u1" }))!;
  await sparaKundprislista({ companyId: "craft", namn: "Partner", rabatt: 0.5, priser: [], mottagare: [{ typ: "kund", id: kundId }], av: "u1" });
  const grund = { companyId: "craft", clubId: "aik", skapadAv: "p1", saljare: "P", rubrik: "R", produkter: [a.id], kundId };
  assert.equal((await forslagetsRader(await skapaForslag(grund)))[0].pris, 156, "bolagets pris, inte partnerns");
  const utan = await skapaForslag({ ...grund, visaPriser: false });
  assert.equal(utan.visaPriser, false);
  assert.equal((await forslagetsRader((await hamtaForslag(utan.id))!))[0].pris, null);
  assert.equal((await listaForslag({ companyId: "craft", insyn: { roll: "partner", userId: "p2", klubbar: ["aik"], kundId } })).length, 2, "kollegan i samma företag ser dem");
});

test("materialet ur ett förslag visar bara prislistans priser när de är valda, aldrig genom ett annat val", async () => {
  const a = await produkt("craft", "aik", "A");
  await sattPris("craft", "A", 150, 24);
  const f = await skapaForslag({ companyId: "craft", clubId: "aik", skapadAv: "s1", saljare: "S", rubrik: "R", produkter: [a.id] });
  const visar = async (pris?: "lista" | "butik" | "inga") => JSON.stringify(await forslagetsUnderlag(f, { namn: "Craft", epost: "" }, pris)).includes("150");
  assert.deepEqual([await visar(), await visar("lista"), await visar("butik"), await visar("inga")], [true, true, false, false]);
});
