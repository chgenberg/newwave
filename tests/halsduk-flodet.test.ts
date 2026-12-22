import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { POST as publicera } from "@/app/api/v1/craft/designs/[id]/publish/route";
import { POST as forhandsvisa } from "@/app/api/v1/craft/preview/route";
import { POST as laggTill } from "@/app/api/v1/craft/products/route";
import { GET as sasonger } from "@/app/api/v1/craft/sasong/route";
import { productOptions } from "@/components/poc/craft/catalogOptions";
import { sattValbara } from "@/lib/bolag/produkter";
import { flodeslage, halsdukenPa, sattHalsduken } from "@/lib/halsduk/lage";
import { clubProductDrafts, pocClub } from "@/lib/poc/build";
import { pocCatalog, SCARF_SKU, sellable } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { demoSkus } from "@/lib/poc/demo";
import { insertDesign } from "@/lib/poc/store";
import { BARA_API_PLAGG, doldIFlodet } from "@/lib/poc/urval";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Den stickade halsduken i klubbflödet (krav U1 2, U2 7.1): av från start, påslagen per bolag, och hela vägen när den är på. */

createRequire(import.meta.url)("playwright-core");
const KLUBB = "aik-friidrott";

before(async () => {
  await testdatabas();
  // Klubbarnas modul läses in en gång i taget: två utkast samtidigt i början krockar i testernas laddare.
  if (await pocClub(KLUBB)) await clubProductDrafts({ id: "varm", name: "Varm", source: { type: "ordmall", template: "kapsel" }, createdAt: "" }, [KLUBB], pocCatalog().filter((p) => p.kind === "plagg").slice(0, 1).map((p) => p.sku));
});
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, halsduk_val, bolag_produkter, bolag_publicering CASCADE");
});
after(stang);

const post = (cookie: string, body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) });
const med = (id: string) => ({ params: Promise.resolve({ id }) });
const design = (companyId = "craft", template = "kapsel") => insertDesign({ name: "Kapseln", source: { type: "ordmall", template }, companyId });
const finns = async () => BARA_API_PLAGG && sellable(SCARF_SKU) && Boolean(await pocClub(KLUBB));

test("halsduken är av från start, slås på per bolag, och utan bolag gäller bara byggflaggan", async (t) => {
  if (!BARA_API_PLAGG) return t.skip("byggflaggan visar halsduken för alla");
  const halsduk = { kind: "halsduk" };
  assert.equal(await halsdukenPa("craft"), false);
  assert.deepEqual(await flodeslage("craft"), { halsduk: false });
  assert.equal(doldIFlodet(halsduk, await flodeslage("craft")), true);
  await sattHalsduken("craft", true, "u1");
  assert.equal(doldIFlodet(halsduk, await flodeslage("craft")), false);
  assert.equal(doldIFlodet(halsduk, await flodeslage("merch-mechanics")), true, "det andra bolaget är orört");
  assert.equal(doldIFlodet(halsduk, await flodeslage(null)), true);
  assert.equal(doldIFlodet(halsduk), true, "anropen utan läge är som förut");
  // Kepsen och det broderade följer inte med: brytaren gäller halsduken.
  assert.equal(doldIFlodet({ kind: "keps" }, await flodeslage("craft")), true);
  await sattHalsduken("craft", false, "u1");
  assert.equal(await halsdukenPa("craft"), false);
});

test("produktvalet, säsongerna och demon visar halsduken bara när bolaget slagit på den", async (t) => {
  if (!(await finns())) return t.skip("halsduken säljs inte här");
  const cookie = await inloggadSom("admin");
  const val = async (bolag: string) => (await productOptions({ bara: "nwg", bolag })).map((p) => p.sku);
  const sasong = async () => ((await (await sasonger(new Request("http://localhost/api/v1/craft/sasong", { headers: { cookie } }))).json()) as { seasons: { nature: string; skus: string[] }[] }).seasons;
  const fore = { val: await val("craft"), sasong: await sasong(), demo: demoSkus(await flodeslage("craft")) };
  assert.ok(!fore.val.includes(SCARF_SKU) && !fore.demo.includes(SCARF_SKU) && fore.sasong.every((s) => !s.skus.includes(SCARF_SKU)));

  await sattHalsduken("craft", true, "u1");
  assert.ok((await val("craft")).includes(SCARF_SKU));
  assert.ok(!(await val("merch-mechanics")).includes(SCARF_SKU));
  assert.ok(demoSkus(await flodeslage("craft")).includes(SCARF_SKU));
  const vinter = (await sasong()).filter((s) => s.nature === "vinter");
  assert.ok(vinter.length && vinter.every((s) => s.skus.includes(SCARF_SKU)));
  assert.ok((await sasong()).filter((s) => s.nature === "sommar").every((s) => !s.skus.includes(SCARF_SKU)));
  // Prislistorna läser bolagets egna: halsduken får pris och minsta antal där när den är på, men inte hos det andra bolaget.
  const priser = async (egna: string) => (await productOptions({ bara: "nwg", egna })).some((p) => p.sku === SCARF_SKU);
  assert.deepEqual([await priser("craft"), await priser("merch-mechanics")], [true, false]);

  await sattHalsduken("craft", false, "u1");
  assert.deepEqual({ val: await val("craft"), sasong: await sasong(), demo: demoSkus(await flodeslage("craft")) }, fore, "av igen är som från början");
});

test("ett äldre avval bland produkterna hindrar inte halsduken när den slås på", async (t) => {
  if (!(await finns())) return t.skip("halsduken säljs inte här");
  await sattValbara("craft", [SCARF_SKU, "annan"], [], "u1");
  await sattValbara("merch-mechanics", [SCARF_SKU], [], "u1");
  await sattHalsduken("craft", true, "u1");
  assert.ok((await productOptions({ bara: "nwg", bolag: "craft" })).some((p) => p.sku === SCARF_SKU));
  const rader = await query<{ company_id: string; sku: string }>("SELECT company_id, sku FROM bolag_produkter WHERE NOT valbar ORDER BY company_id");
  assert.deepEqual(rader.map((r) => [r.company_id, r.sku]), [["craft", "annan"], ["merch-mechanics", SCARF_SKU]], "de andra avvalen är orörda");
});

test("av: halsduken visas inte, publiceras inte och läggs inte i en shop. På: den går hela vägen", async (t) => {
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  const cookie = await inloggadSom("admin");
  const d = await design();
  const skicka = { clubIds: [KLUBB], skus: [SCARF_SKU] };
  assert.equal((await publicera(post(cookie, skicka), med(d.id))).status, 400);
  assert.equal((await laggTill(post(cookie, { clubId: KLUBB, designId: d.id, sku: SCARF_SKU }))).status, 400);
  assert.deepEqual(((await (await forhandsvisa(post(cookie, { designId: d.id, ...skicka }))).json()) as { items: unknown[] }).items, []);
  assert.equal((await query("SELECT 1 FROM club_products")).length, 0);

  await sattHalsduken("craft", true, "u1");
  const { items } = (await (await forhandsvisa(post(cookie, { designId: d.id, ...skicka }))).json()) as { items: { kind: string; mockupUrl: string; review: { besked: string; stickat: boolean }; garn?: unknown }[] };
  assert.equal(items.length, 1);
  assert.deepEqual([items[0].kind, items[0].review.besked, items[0].review.stickat, items[0].garn], ["halsduk", "godkänd", true, undefined]);
  const r = await publicera(post(cookie, skicka), med(d.id));
  assert.equal(r.status, 200);
  const [p] = await query<{ kind: string; status: string; spec: Record<string, unknown> }>("SELECT kind, status, spec FROM club_products");
  assert.deepEqual([p.kind, p.status], ["halsduk", "publicerad"]);
  // Utan färgpaket är specifikationen som förut: inget om garn, och inget om kontrollen.
  assert.ok(!("garn" in p.spec) && !("stopp" in p.spec));

  // Ett annat bolag har den fortfarande av, och en granskare i det publicerar den inte.
  const andra = await inloggadSom("admin", "merch-mechanics");
  assert.equal((await publicera(post(andra, skicka), med((await design("merch-mechanics")).id))).status, 400);
  // Den som inte får publicera får det inte för att halsduken är på.
  assert.equal((await publicera(post(await inloggadSom("designer"), skicka), med(d.id))).status, 403);
});

test("klarar wordmarket inte stickningen blir halsduken klassisk, och det står i förhandsvisningen", async (t) => {
  const klubb = "stangebro-united";
  if (!(await finns()) || !(await pocClub(klubb))) return t.skip("halsduken eller klubben finns inte här");
  await sattHalsduken("craft", true, "u1");
  const d = await design("craft", "retro-skript");
  const { items } = (await (await forhandsvisa(post(await inloggadSom("admin"), { designId: d.id, clubIds: [klubb], skus: [SCARF_SKU] }))).json()) as { items: { note?: string; review: { besked: string } }[] };
  assert.match(items[0].note ?? "", /klassisk/);
  assert.equal(items[0].review.besked, "godkänd", "den klassiska halsduken går att sticka");
});
