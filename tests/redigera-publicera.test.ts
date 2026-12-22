import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { POST as skapaDesign } from "@/app/api/v1/craft/designs/route";
import { POST as publiceraDesign } from "@/app/api/v1/craft/designs/[id]/publish/route";
import { POST as taBortDesign } from "@/app/api/v1/craft/designs/[id]/remove/route";
import { PATCH as andraProdukt } from "@/app/api/v1/craft/products/[id]/route";
import { POST as skapaInnehall } from "@/app/api/v1/craft/innehall/route";
import { PATCH as andraInnehall } from "@/app/api/v1/craft/innehall/[id]/route";
import { POST as skickaMejl } from "@/app/api/v1/craft/innehall/skicka/route";
import { DELETE as taBortBild, POST as skapaBild } from "@/app/api/v1/craft/innehall/miljobild/route";
import { POST as klubbadresser } from "@/app/api/v1/craft/klubbmejl/route";
import { POST as forbered } from "@/app/api/v1/craft/nwg/forbered/route";
import { POST as newwave } from "@/app/api/v1/craft/nwg/newwave/route";
import { POST as nyPlan } from "@/app/api/v1/craft/sasong/route";
import { DELETE as taBortPlan } from "@/app/api/v1/craft/sasong/[id]/route";
import { PUT as valda } from "@/app/api/v1/newwave/wordmark/featured/route";
import { POST as avbryt } from "@/app/api/v1/orders/[id]/cancel/route";
import { POST as omsand } from "@/app/api/v1/orders/[id]/retry-erp/route";
import { KANALER, kanalerPa, sattKanal } from "@/lib/bolag/publicering";
import { KAKA, kontoNyckel } from "@/lib/konto/kaka";
import { sattRatt, sattRoll, skapaAnvandare, skapaSession } from "@/lib/konto/repo";
import type { Ratt, Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";
import { stilLage } from "@/lib/nwg/stil";
import { registryClubs } from "@/lib/poc/build";
import { pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { createPlan, listPlans, runDuePlans } from "@/lib/poc/seasons";
import { getClubProduct, insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { doldIFlodet } from "@/lib/poc/urval";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Rättigheten Redigera (krav 14.2) i routerna som ändrar något, och vart bolaget publicerar (krav 10.2). */

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, bolag_produkter, bolag_publicering CASCADE");
  await listPlans(null);
  await query("TRUNCATE poc_season_plans");
});
after(stang);

async function person(roll: Roll, ratter: Partial<Record<Ratt, boolean>> = {}, bolag = "craft") {
  const u = await skapaAnvandare({ email: `${roll}-${Object.keys(ratter).join("-")}-${bolag}@exempel.se` });
  await sattRoll(u.id, bolag, roll);
  for (const [r, pa] of Object.entries(ratter)) assert.ok(await sattRatt(u.id, bolag, r as Ratt, pa, null));
  const s = await skapaSession(u.id, "lank", bolag);
  return `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}`;
}
const anrop = (cookie: string | null, body: unknown = {}, method = "POST") => new Request("http://localhost/api", { method, headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const med = (id: string) => ({ params: Promise.resolve({ id }) });
const fel = async (r: Response) => ((await r.json()) as { error?: string }).error ?? "";

/** Routerna som ändrar något hos bolaget. En tom kropp räcker: rättigheten avgörs före allt annat. */
const REDIGERAR: [string, (r: Request) => Promise<Response>, string?][] = [
  ["ny design", (r) => skapaDesign(r)],
  ["nytt innehåll", (r) => skapaInnehall(r)],
  ["ändrat innehåll", (r) => andraInnehall(r, med("finns-inte")), "PATCH"],
  ["ny miljöbild", (r) => skapaBild(r)],
  ["borttagen miljöbild", (r) => taBortBild(r), "DELETE"],
  ["förbered produkter", (r) => forbered(r)],
  ["borttagen plan", (r) => taBortPlan(r, med("plan-finns-inte")), "DELETE"],
  ["valda wordmarks", (r) => valda(r), "PUT"],
];

test("den utan rättigheten Redigera får inte ändra något, också med andra rättigheter kvar", async () => {
  const utan = await person("designer", { redigera: false });
  // Läsaren som får godkänna är personal, men får fortfarande inte redigera.
  const godkannare = await person("lasare", { godkanna: true });
  const granskare = await person("granskare", { redigera: false });
  for (const [namn, route, metod] of REDIGERAR) {
    for (const c of [utan, godkannare, granskare]) {
      const r = await route(anrop(c, {}, metod));
      assert.equal(r.status, 403, namn);
      assert.match(await fel(r), /inte redigera/, namn);
    }
    assert.equal((await route(anrop(null, {}, metod))).status, 401, `${namn}, utan inloggning`);
    for (const roll of ["partner", "klubb", "saljare", "lasare"] as const) assert.equal((await route(anrop(await person(roll), {}, metod))).status, 403, `${namn}, ${roll}`);
  }
  assert.equal((await query("SELECT 1 FROM designs")).length, 0);
});

test("rollerna som redigerade förut gör det fortfarande", async () => {
  for (const roll of ["admin", "designer", "granskare"] as const) {
    const c = await person(roll);
    for (const [namn, route, metod] of REDIGERAR.filter(([n]) => n !== "förbered produkter")) assert.ok(![401, 403].includes((await route(anrop(c, {}, metod))).status), `${roll}: ${namn}`);
  }
  const kan = await skapaDesign(anrop(await person("designer"), { name: "Retro", template: "kapsel" }));
  assert.equal(kan.status, 200);
  assert.equal((await query<{ company_id: string }>("SELECT company_id FROM designs"))[0].company_id, "craft");
});

test("shopordrarna och klubbarnas adresser kräver sina egna rättigheter", async () => {
  const godkannare = await person("lasare", { godkanna: true });
  for (const r of [await avbryt(anrop(godkannare), med("po-1")), await omsand(anrop(godkannare), med("po-1")), await klubbadresser(anrop(godkannare, { clubs: {} }))]) assert.equal(r.status, 403);
  assert.equal((await avbryt(anrop(null), med("po-1"))).status, 401);
  const designer = await person("designer");
  assert.equal((await avbryt(anrop(designer), med("po-finns-inte"))).status, 404);
  assert.equal((await klubbadresser(anrop(designer, { clubs: {} }))).status, 200);
});

const skus = () => pocCatalog().filter((p) => !doldIFlodet(p)).map((p) => p.sku);
const design = (companyId: string) => insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId });

test("utan inställning publicerar bolaget överallt, och en avstängd kanal gäller bara det egna bolaget", async () => {
  assert.deepEqual(await kanalerPa("craft"), { shoppar: true, newwave: true, mejl: true });
  for (const k of KANALER) await sattKanal("craft", k, false, "u1");
  assert.deepEqual(await kanalerPa("craft"), { shoppar: false, newwave: false, mejl: false });
  assert.deepEqual(await kanalerPa("merch-mechanics"), { shoppar: true, newwave: true, mejl: true });

  const [sku] = skus();
  const klubb = (await registryClubs())[0][0];
  const d = await design("craft");
  const andra = await design("merch-mechanics");
  const granskare = await person("granskare");
  const hosAndra = await person("granskare", {}, "merch-mechanics");
  const shop = await publiceraDesign(anrop(granskare, { clubIds: [klubb], skus: [sku] }), med(d.id));
  assert.equal(shop.status, 403);
  assert.match(await fel(shop), /publicerar inte till shopparna/);
  assert.equal((await nyPlan(anrop(granskare, { designId: d.id, clubIds: [klubb], skus: [sku], runAt: "2027-03-01T08:00:00Z" }))).status, 403);
  assert.match(await fel(await skickaMejl(anrop(granskare, { designId: d.id }))), /mejlar inte klubbarna/);
  for (const vad of ["kontroll", "uppladdning", "pa"]) assert.equal((await newwave(anrop(granskare, { designIds: [d.id], vad }))).status, 403, vad);
  // Att stänga av det som redan ligger hos New Wave, och att avbryta, går ändå.
  for (const vad of ["av", "avbryt"]) assert.equal((await newwave(anrop(granskare, { designIds: [d.id], vad }))).status, 200, vad);
  assert.notEqual((await publiceraDesign(anrop(hosAndra, { clubIds: [klubb], skus: [sku] }), med(andra.id))).status, 403, "det andra bolaget är orört");
  // Rättigheten går före: designern får rollens besked, inte bolagets.
  assert.match(await fel(await publiceraDesign(anrop(await person("designer"), { clubIds: [klubb], skus: [sku] }), med(d.id))), /Din roll/);
});

test("med shopparna avstängda går en produkt att ta bort men inte att lägga tillbaka", async () => {
  const d = await design("craft");
  const [p] = await upsertClubProducts([{ designId: d.id, clubId: "aik", sku: "X1", kind: "plagg", title: "X", priceSek: 100, mockupUrl: "", spec: { club: { id: "aik", name: "AIK" } }, status: "publicerad" }]);
  await sattKanal("craft", "shoppar", false, "u1");
  const granskare = await person("granskare");
  const satt = (status: string) => andraProdukt(anrop(granskare, { status }, "PATCH"), med(p.id));
  assert.equal((await satt("borttagen")).status, 200);
  assert.equal((await satt("publicerad")).status, 403);
  assert.equal((await getClubProduct(p.id, "craft"))?.status, "borttagen");
  await sattKanal("craft", "shoppar", true, "u1");
  assert.equal((await satt("publicerad")).status, 200);
});

test("med shopparna avstängda går designen att ta bort ur alla shoppar, men ångra lägger inte tillbaka den", async () => {
  const d = await design("craft");
  const [p] = await upsertClubProducts([{ designId: d.id, clubId: "aik", sku: "X1", kind: "plagg", title: "X", priceSek: 100, mockupUrl: "", spec: { club: { id: "aik", name: "AIK" } }, status: "publicerad" }]);
  await sattKanal("craft", "shoppar", false, "u1");
  const granskare = await person("granskare");
  const bort = await taBortDesign(anrop(granskare), med(d.id));
  assert.deepEqual([bort.status, (await bort.json()).removed], [200, 1]);
  const angra = () => taBortDesign(anrop(granskare, { restore: [p.id] }), med(d.id));
  const nej = await angra();
  assert.equal(nej.status, 403);
  assert.match(await fel(nej), /publicerar inte till shopparna/);
  assert.equal((await getClubProduct(p.id, "craft"))?.status, "borttagen");
  await sattKanal("craft", "shoppar", true, "u1");
  assert.equal((await (await angra()).json()).restored, 1);
  assert.equal((await getClubProduct(p.id, "craft"))?.status, "publicerad");
});

test("en plan vars dag kommer när shopparna är avstängda publiceras inte, och ligger kvar", async () => {
  const [sku] = skus();
  const klubb = (await registryClubs())[0][0];
  const d = await design("craft");
  await createPlan({ designId: d.id, clubIds: [klubb], skus: [sku], runAt: "2027-03-01T08:00:00Z", content: false }, "craft");
  await query("UPDATE poc_season_plans SET run_at = now() - interval '1 minute'");
  await sattKanal("craft", "shoppar", false, "u1");
  const [p] = await runDuePlans("http://localhost");
  assert.equal(p.status, "fel");
  assert.match(p.error ?? "", /publicerar inte till shopparna/);
  assert.equal((await query("SELECT 1 FROM club_products")).length, 0);
});

test("det som väntar på New Wave släpps när bolaget stänger av kanalen", async () => {
  const [a, b] = [await design("craft"), await design("merch-mechanics")];
  await stilLage(null); // Skapar tabellen.
  for (const d of [a, b]) {
    const [p] = await upsertClubProducts([{ designId: d.id, clubId: "aik", sku: "X1", kind: "plagg", title: "X", priceSek: 100, mockupUrl: "", spec: {}, status: "publicerad" }]);
    await query("INSERT INTO nwg_styles (club_product_id, referens, produktnummer, design_id, club_id, status, begard, begard_at) VALUES ($1, 'r', $1, $2, 'aik', 'förberedd', 'uppladdning', now())", [p.id, d.id]);
  }
  await sattKanal("craft", "newwave", false, "u1");
  const lage = new Map((await query<{ design_id: string; begard: string | null }>("SELECT design_id, begard FROM nwg_styles")).map((r) => [r.design_id, r.begard]));
  assert.deepEqual([lage.get(a.id), lage.get(b.id)], [null, "uppladdning"]);
});
