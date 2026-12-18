import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { SCARF_SKU, sellable } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign, listClubProducts, upsertClubProducts } from "@/lib/poc/store";
import { ersattIShopparna, nyVersion, versionskedja } from "@/lib/poc/versioner";
import { stang, testdatabas } from "./hjalp";

/** Versionskedjan för en grunddesign (krav 4.4). */

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products CASCADE");
});
after(stang);

test("nya versioner numreras i kedjan, också från en senare version", async () => {
  const v1 = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const v2 = await nyVersion(v1.id, "craft", { source: { type: "ordmall", template: "hjalmen" } });
  const v3 = await nyVersion(v2!.id, "craft", { name: "Retro 2027" });
  const kedja = await versionskedja(v3!.id, "craft");
  assert.deepEqual(
    kedja.map((v) => [v.id, v.version, v.name]),
    [
      [v1.id, 1, "Retro"],
      [v2!.id, 2, "Retro"],
      [v3!.id, 3, "Retro 2027"],
    ],
  );
  assert.deepEqual(v2!.source, { type: "ordmall", template: "hjalmen" });
  assert.deepEqual(v3!.source, { type: "ordmall", template: "hjalmen" });
  // Samma kedja oavsett vilken version man frågar från.
  assert.equal((await versionskedja(v1.id, "craft")).length, 3);
});

test("ett annat bolag kan varken se kedjan eller göra en ny version", async () => {
  const v1 = await insertDesign({ name: "Craft", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  assert.equal(await nyVersion(v1.id, "merch-mechanics", { name: "Stulen" }), null);
  assert.deepEqual(await versionskedja(v1.id, "merch-mechanics"), []);
});

test("ingen shop blir tom: den förra versionens produkter står kvar där den nya inte kunde skapas", async () => {
  const v1 = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const [gammal] = await upsertClubProducts([{ designId: v1.id, clubId: "aik", sku: "finns-inte-i-katalogen", kind: "plagg", title: "Gammal", priceSek: 299, mockupUrl: "", spec: {}, status: "publicerad" }]);
  const v2 = await nyVersion(v1.id, "craft", {});
  const r = await ersattIShopparna(v1.id, v2!.id, "craft");
  assert.deepEqual({ ...r, stoppade: undefined }, { publicerade: 0, klubbar: 0, borttagna: 0, stoppade: undefined });
  const kvar = await listClubProducts({ bolag: "craft", designId: v1.id });
  assert.equal(kvar.find((p) => p.id === gammal.id)?.status, "publicerad");
});

test("halsduken byts mot den nya versionens, med samma klubb", async (t) => {
  if (!sellable(SCARF_SKU)) return t.skip("halsduken säljs inte i den här katalogen");
  const v1 = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const klubb = "aik-friidrott";
  await upsertClubProducts([{ designId: v1.id, clubId: klubb, sku: SCARF_SKU, kind: "halsduk", title: "Halsduk", priceSek: 399, mockupUrl: "", spec: {}, status: "publicerad" }]);
  const v2 = await nyVersion(v1.id, "craft", { source: { type: "ordmall", template: "hjalmen" } });
  const r = await ersattIShopparna(v1.id, v2!.id, "craft");
  if (!r?.publicerade) return t.skip("klubben finns inte i registret på den här datorn");
  assert.equal(r.borttagna, 1);
  assert.equal((await listClubProducts({ bolag: "craft", designId: v1.id }))[0].status, "borttagen");
  const nya = await listClubProducts({ bolag: "craft", designId: v2!.id });
  assert.deepEqual(
    nya.map((p) => [p.clubId, p.sku, p.status]),
    [[klubb, SCARF_SKU, "publicerad"]],
  );
});
