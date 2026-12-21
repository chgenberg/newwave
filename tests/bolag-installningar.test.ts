import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { POST as publicera } from "@/app/api/v1/craft/designs/[id]/publish/route";
import { POST as laggTill } from "@/app/api/v1/craft/products/route";
import { productOptions } from "@/components/poc/craft/catalogOptions";
import { klubbarMedSortiment } from "@/lib/b2b/order";
import { avvaldaProdukter, sattValbara, valbaraProdukter } from "@/lib/bolag/produkter";
import { KAKA, kontoNyckel } from "@/lib/konto/kaka";
import { klubbarSomFinns } from "@/lib/konto/klubbsok";
import { sattKlubbar, sattRoll, skapaAnvandare, skapaSession } from "@/lib/konto/repo";
import type { Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";
import { registryClubs } from "@/lib/poc/build";
import { pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { createPlan, listPlans } from "@/lib/poc/seasons";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { doldIFlodet } from "@/lib/poc/urval";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Bolagets egna inställningar (krav 14.2, 14.5): klubbarna och produkterna det arbetar med. Utan inställning gäller alla. */

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, bolag_produkter CASCADE");
});
after(stang);

const skus = () => pocCatalog().filter((p) => !doldIFlodet(p)).map((p) => p.sku);

async function kaka(roll: Roll, bolag = "craft") {
  const u = await skapaAnvandare({ email: `${roll}-${bolag}@exempel.se` });
  await sattRoll(u.id, bolag, roll);
  const s = await skapaSession(u.id, "lank", bolag);
  return `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}`;
}
const design = (companyId: string) => insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId });
const post = (body: unknown, cookie: string) => new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) });

test("utan inställning är alla produkter valbara, och ett avval gäller bara det egna bolaget", async () => {
  const [a, b] = skus();
  assert.deepEqual(await valbaraProdukter("craft", [a, b]), [a, b]);
  await sattValbara("craft", [a, b], [b], "u1");
  assert.deepEqual(await valbaraProdukter("craft", [a, b, "NY"]), [b, "NY"], "ett nytt plagg är valbart direkt");
  assert.deepEqual(await valbaraProdukter("merch-mechanics", [a, b]), [a, b]);
  const [hos, andra] = await Promise.all([productOptions({ bolag: "craft" }), productOptions({ bolag: "merch-mechanics" })]);
  assert.ok(!hos.some((p) => p.sku === a) && andra.some((p) => p.sku === a));
  await sattValbara("craft", [a, b], [a, b], "u1");
  assert.equal((await avvaldaProdukter("craft")).size, 0);
});

test("en avvald produkt går inte att publicera, och en klubb utanför bolaget inte heller", async () => {
  const [a, b] = skus();
  const klubb = (await registryClubs())[0][0];
  const d = await design("craft");
  const [granskare, lasare, partner] = await Promise.all([kaka("granskare"), kaka("lasare"), kaka("partner")]);
  await sattValbara("craft", [a, b], [b], "u1");
  const pub = (cookie: string, body: object) => publicera(post(body, cookie), { params: Promise.resolve({ id: d.id }) });
  const nej = await pub(granskare, { clubIds: [klubb], skus: [a, b] });
  assert.equal(nej.status, 403);
  assert.match(((await nej.json()) as { error: string }).error, new RegExp(`valt bort: ${a}`));
  assert.equal((await laggTill(post({ clubId: klubb, designId: d.id, sku: a }, granskare))).status, 403);
  for (const c of [lasare, partner]) assert.ok([401, 403].includes((await pub(c, { clubIds: [klubb], skus: [b] })).status), "fel roll");
  await sattKlubbar("craft", ["en-annan-klubb"]);
  const utanfor = await pub(granskare, { clubIds: [klubb], skus: [b] });
  assert.equal(utanfor.status, 403);
  assert.match(((await utanfor.json()) as { error: string }).error, /hör inte till bolaget/);
});

test("en säsongsplan får bara bolagets klubbar och produkter", async () => {
  const [a, b] = skus();
  const d = await design("craft");
  await sattKlubbar("craft", ["aik"]);
  await sattValbara("craft", [a, b], [b], "u1");
  const plan = { designId: d.id, runAt: "2027-03-01T08:00:00Z", content: false };
  const p = await createPlan({ ...plan, clubIds: ["aik", "bik"], skus: [a, b] }, "craft");
  assert.deepEqual([p.clubIds, p.skus], [["aik"], [b]]);
  await assert.rejects(createPlan({ ...plan, clubIds: ["bik"], skus: [b] }, "craft"), /hör inte till bolaget/);
  await assert.rejects(createPlan({ ...plan, clubIds: ["aik"], skus: [a] }, "craft"), /valt bort/);
  await assert.rejects(createPlan({ ...plan, clubIds: ["aik"], skus: [b] }, "merch-mechanics"), /finns inte/);
  assert.equal((await listPlans("merch-mechanics")).length, 0);
});

test("bolagets klubbar begränsar vilka klubbar som går att beställa för", async () => {
  const d = await design("craft");
  await upsertClubProducts(["aik", "bik"].map((clubId) => ({ designId: d.id, clubId, sku: "X1", kind: "plagg" as const, title: "X", priceSek: 100, mockupUrl: "", spec: { club: { id: clubId, name: clubId } }, status: "publicerad" as const })));
  const ids = async () => (await klubbarMedSortiment("craft")).map((k) => k.id);
  assert.deepEqual(await ids(), ["aik", "bik"]);
  await sattKlubbar("craft", ["bik"]);
  assert.deepEqual(await ids(), ["bik"]);
  assert.deepEqual(await klubbarSomFinns("craft", ["bik", "finns-inte-i-registret"]), ["bik"]);
});
