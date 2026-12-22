import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { andraKanal, kanaler, kontrolleraLank, lankUr, nwgButikFor, nwgButiker, skapaKanal, taBortKanal } from "@/lib/koppling/kanaler";
import { kanalensFlode, kanalLagen, SHOPIFY_HUVUD } from "@/lib/koppling/flode";
import { uppdateraShoplankar } from "@/lib/koppling/shoplank";
import { pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Försäljningskanalerna: butiken hos New Wave per kampanj, produktflödet, beskeden tillbaka och klubbens adress. */

const BAS = "http://localhost:3000";

before(async () => {
  await testdatabas();
  await (await import("@/lib/poc/content")).modelCosts();
  await (await import("@/lib/nwg/stil")).stil("finns-inte");
});
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, orders, order_lines, kanaler, poc_content_drafts, nwg_styles CASCADE");
  await tomKonton();
});
after(stang);

const SKUER = pocCatalog().map((c) => c.sku);
const design = (name: string, companyId = "craft") => insertDesign({ name, source: { type: "ordmall", template: "kapsel" }, companyId });
async function produkt(id: string, designId: string, o: { club?: string; namn?: string; status?: string; pris?: number; bild?: string } = {}) {
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, mockup_url, spec, status) VALUES ($1, $2, $3, $9, 'plagg', $4, $5, $6, $7, $8)", [
    id,
    designId,
    o.club ?? "aik",
    `T-shirt, "${id}"`,
    o.pris ?? 299,
    o.bild ?? "/api/v1/mockup?x=1",
    JSON.stringify({ kind: "plagg", club: { id: o.club ?? "aik", name: o.namn ?? "AIK" }, color: { name: "Svart", hex: "#111111" }, product: { baseId: "nwg-1", garment: "#111111" } }),
    o.status ?? "publicerad",
    // En artikel per produkt: kampanjen har varje artikel en gång per klubb.
    SKUER[Number(id.slice(1))],
  ]);
}
const nyckelanrop = (vag: string, nyckel: string | null, o: { kropp?: unknown } = {}) =>
  new Request(`${BAS}${vag}`, { method: o.kropp ? "POST" : "GET", headers: { "content-type": "application/json", ...(nyckel ? { "x-api-key": nyckel } : {}) }, body: o.kropp ? JSON.stringify(o.kropp) : undefined });

test("butiken hos New Wave: miljöns är standard, bolagets kanal ersätter den och kampanjens egen går före", async () => {
  const [a, b, annan] = [await design("A"), await design("B"), await design("C", "merch-mechanics")];
  assert.deepEqual(await nwgButikFor(a.id, "standardshop"), { id: "standardshop", namn: null, kanalId: null });
  const alla = await skapaKanal("craft", "newwave", { namn: "Craft", butikId: "craftshop", alla: true }, "Elin");
  assert.equal(alla.nyckel, null, "en butik hos New Wave har ingen nyckel till flödet");
  const egen = await skapaKanal("craft", "newwave", { namn: "Derby", butikId: "Derby1", designer: [b.id, annan.id] }, "Elin");
  assert.deepEqual(egen.kanal.designer, [b.id], "ett annat bolags kampanj går inte att välja");
  assert.equal((await nwgButikFor(a.id, "standardshop")).id, "craftshop");
  assert.equal((await nwgButikFor(b.id, "standardshop")).id, "derby1");
  assert.equal((await nwgButikFor(annan.id, "standardshop")).id, "standardshop", "det andra bolagets kampanj påverkas inte");
  assert.deepEqual(await nwgButiker("standardshop"), [
    { id: "standardshop", companyId: null },
    { id: "craftshop", companyId: "craft" },
    { id: "derby1", companyId: "craft" },
  ]);
  await andraKanal(egen.kanal.id, "craft", { aktiv: false });
  assert.equal((await nwgButikFor(b.id, "standardshop")).id, "craftshop");
  await assert.rejects(skapaKanal("merch-mechanics", "newwave", { namn: "X", butikId: "craftshop" }, "Y"), /annat bolag/);
  await assert.rejects(skapaKanal("craft", "newwave", { namn: "X", butikId: "med streck-" }, "Y"), /a–z/);
  assert.equal(await andraKanal(egen.kanal.id, "merch-mechanics", { namn: "Tagen" }), null);
});

test("produktflödet: bara kanalens publicerade produkter, med bild, klubb, storlekar och status", async () => {
  const [a, b, annan] = [await design("Hjälmen"), await design("B"), await design("C", "merch-mechanics")];
  await produkt("p1", a.id);
  await produkt("p2", a.id, { club: "hammarby", namn: "Hammarby IF", pris: 0 });
  await produkt("p3", a.id, { status: "utkast" });
  await produkt("p4", b.id);
  await produkt("p5", annan.id);
  const { kanal, nyckel } = await skapaKanal("craft", "flode", { namn: "Klubbshoppen", designer: [a.id], lank: "https://shop.exempel.se/{klubb}" }, "Elin");
  assert.match(nyckel!, /^nwk_/);
  assert.ok(!JSON.stringify(await query("SELECT * FROM kanaler")).includes(nyckel!), "nyckeln sparas bara som hash");

  const { GET } = await import("@/app/api/v1/kanal/produkter/route");
  assert.equal((await GET(nyckelanrop("/api/v1/kanal/produkter", null))).status, 401);
  assert.equal((await GET(nyckelanrop("/api/v1/kanal/produkter", `${nyckel}x`))).status, 401);
  const r = (await (await GET(nyckelanrop("/api/v1/kanal/produkter", nyckel))).json()) as { total: number; products: Awaited<ReturnType<typeof kanalensFlode>>["products"] };
  assert.deepEqual([r.total, r.products.map((p) => p.id)], [2, ["p1", "p2"]]);
  const [p1, p2] = r.products;
  assert.deepEqual([p1.status, p1.club.name, p1.club.shopUrl, p1.price?.amount, p1.collection.name, p1.collection.version], ["active", "AIK", "https://shop.exempel.se/aik", 299, "Hjälmen", 1]);
  assert.match(p1.images[0], /\/api\/v1\/kanal\/bild\/p1\.jpg\?n=/);
  assert.deepEqual([p2.status, p2.problems.includes("Pris saknas"), p2.price], ["draft", true, null]);
  // Samma signerade adress varje gång under månaden: shoppen ska inte tro att bilden är ny.
  assert.equal((await kanalensFlode(kanal, BAS)).products[0].images[0].split("?")[0], p1.images[0].split("?")[0]);

  const csv = await (await GET(nyckelanrop("/api/v1/kanal/produkter?format=csv", nyckel))).text();
  const rader = csv.trim().split("\r\n");
  assert.equal(rader[0], SHOPIFY_HUVUD);
  // En rad per storlek, och produktens uppgifter bara på den första.
  assert.equal(rader.length, 1 + p1.variants.length + p2.variants.length);
  assert.ok(p1.variants.length > 1);
  const forsta = rader.filter((x) => x.includes("<p>"));
  assert.equal(forsta.length, 2);
  assert.ok(forsta[0].includes('"T-shirt, ""p1"""'), "citattecken och komman skyddas");
  assert.ok(forsta[0].endsWith(",active") && forsta[1].endsWith(",draft"));

  // Kanalen stängs av: nyckeln slutar gälla.
  await andraKanal(kanal.id, "craft", { aktiv: false });
  assert.equal((await GET(nyckelanrop("/api/v1/kanal/produkter", nyckel))).status, 401);
});

test("beskeden från shoppen: publiceringen och felen syns per kanal, bara för kanalens egna produkter", async () => {
  const [a, annan] = [await design("A"), await design("C", "merch-mechanics")];
  await produkt("p1", a.id);
  await produkt("p2", a.id);
  await produkt("p3", a.id);
  await produkt("p5", annan.id);
  const { kanal, nyckel } = await skapaKanal("craft", "flode", { namn: "Klubbshoppen", alla: true }, "Elin");
  const { POST } = await import("@/app/api/v1/kanal/status/route");
  const besked = (products: unknown[], k: string | null = nyckel) => POST(nyckelanrop("/api/v1/kanal/status", k, { kropp: { products } }));
  assert.equal((await besked([{ id: "p1", status: "published" }], "fel")).status, 401);
  assert.equal((await besked([{ id: "p1", status: "klar" }])).status, 400);
  const r = await besked([{ id: "p1", status: "published", externalId: "gid-1", url: "https://shop.exempel.se/p1" }, { id: "p2", status: "error", message: "Bilden är för stor" }, { id: "p5", status: "published" }]);
  assert.deepEqual(await r.json(), { saved: 2, unknown: ["p5"] });
  const lage = (await kanalLagen("craft", await kanaler("craft")))[kanal.id];
  assert.deepEqual([lage.produkter, lage.publicerade, lage.vantar, lage.fel, lage.problem[0].text], [3, 1, 1, 1, "Bilden är för stor"]);
  // Produkten tas ur sortimentet: shoppen får veta att den ska bort.
  await query("UPDATE club_products SET status = 'borttagen', updated_at = now() WHERE id = 'p1'");
  assert.deepEqual((await kanalensFlode(kanal, BAS)).removed, ["p1"]);
});

test("klubbens adress: egen adress, sedan kanalens mönster, sedan dagens, och utkasten följer med", async () => {
  const a = await design("A");
  await query(
    `INSERT INTO poc_content_drafts (id, design_id, design_name, club_id, club_name, shop_url, products, texts, mail, status) VALUES
     ('u1', $1, 'A', 'aik', 'AIK', 'https://www.nextwaveproduction.se/intersport/aik', '[]', '{"instagram":"Köp: https://www.nextwaveproduction.se/intersport/aik"}', '{"body":"https://www.nextwaveproduction.se/intersport/aik"}', 'utkast'),
     ('u2', $1, 'A', 'hammarby', 'Hammarby', 'https://www.nextwaveproduction.se/intersport/hammarby', '[]', '{}', '{"body":"https://www.nextwaveproduction.se/intersport/hammarby"}', 'skickat')`,
    [a.id],
  );
  assert.equal(lankUr(await kanaler("craft"), a.id, "aik"), null);
  assert.equal(await uppdateraShoplankar("craft"), 0, "utan kanal ändras inget");
  const { kanal } = await skapaKanal("craft", "flode", { namn: "Shoppen", alla: true }, "Elin");
  await andraKanal(kanal.id, "craft", { lank: "https://shop.exempel.se/{klubb}?k=1", lankar: { hammarby: "https://hammarby.exempel.se" } });
  const lista = await kanaler("craft");
  assert.equal(lankUr(lista, a.id, "aik"), "https://shop.exempel.se/aik?k=1");
  assert.equal(lankUr(lista, a.id, "hammarby"), "https://hammarby.exempel.se");
  assert.equal(await uppdateraShoplankar("craft"), 2);
  const rad = async (id: string) => (await query<{ shop_url: string; texts: { instagram?: string }; mail: { body: string } }>("SELECT shop_url, texts, mail FROM poc_content_drafts WHERE id = $1", [id]))[0];
  assert.deepEqual([(await rad("u1")).shop_url, (await rad("u1")).texts.instagram, (await rad("u1")).mail.body], ["https://shop.exempel.se/aik?k=1", "Köp: https://shop.exempel.se/aik?k=1", "https://shop.exempel.se/aik?k=1"]);
  assert.deepEqual([(await rad("u2")).shop_url, (await rad("u2")).mail.body], ["https://hammarby.exempel.se", "https://www.nextwaveproduction.se/intersport/hammarby"], "ett skickat mejl ändras inte");
  await taBortKanal(kanal.id, "craft");
  await uppdateraShoplankar("craft");
  assert.match((await rad("u1")).shop_url, /\/intersport\/aik$/);

  for (const fel of ["http://shop.exempel.se/{klubb}", "https://shop.exempel.se/", "https://shop.exempel.se/{annat}", "javascript:alert(1)", 'https://shop.exempel.se/{klubb}"><x'])
    assert.throws(() => kontrolleraLank(fel, true), /https|klubb/, fel);
  assert.throws(() => kontrolleraLank("https://shop.exempel.se/{klubb}", false));
});

test("kanalernas router: personalen läser, bara administratören ändrar, och aldrig ett annat bolags", async () => {
  const lista = await import("@/app/api/v1/craft/kanaler/route");
  const en = await import("@/app/api/v1/craft/kanaler/[id]/route");
  const csv = await import("@/app/api/v1/craft/kanaler/[id]/csv/route");
  const req = (metod: string, kaka: string, kropp?: unknown) => new Request(`${BAS}/api/v1/craft/kanaler`, { method: metod, headers: { cookie: kaka, "content-type": "application/json" }, body: kropp ? JSON.stringify(kropp) : undefined });
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  const [admin, designer, saljare, annan] = [await inloggadSom("admin"), await inloggadSom("designer"), await inloggadSom("saljare"), await inloggadSom("admin", "merch-mechanics")];
  const ny = { typ: "flode", namn: "Shoppen", alla: true };
  assert.equal((await lista.POST(req("POST", "", ny))).status, 401);
  assert.equal((await lista.POST(req("POST", saljare, ny))).status, 401);
  assert.equal((await lista.POST(req("POST", designer, ny))).status, 403);
  const skapad = await lista.POST(req("POST", admin, ny));
  assert.equal(skapad.status, 201);
  const { kanal, nyckel } = (await skapad.json()) as { kanal: { id: string }; nyckel: string };
  assert.equal((await lista.GET(req("GET", saljare))).status, 401);
  const syns = async (kaka: string) => ((await (await lista.GET(req("GET", kaka))).json()) as { kanaler: { id: string }[] }).kanaler.map((k) => k.id);
  assert.deepEqual([await syns(designer), await syns(annan)], [[kanal.id], []]);

  assert.equal((await en.PATCH(req("PATCH", designer, { namn: "X" }), ctx(kanal.id))).status, 403);
  assert.equal((await en.PATCH(req("PATCH", annan, { namn: "X" }), ctx(kanal.id))).status, 404);
  assert.equal((await en.PATCH(req("PATCH", admin, { lank: "ftp://x" }), ctx(kanal.id))).status, 400);
  assert.equal((await en.PATCH(req("PATCH", admin, { namn: "Nya shoppen" }), ctx(kanal.id))).status, 200);
  assert.equal((await en.POST(req("POST", annan), ctx(kanal.id))).status, 404);
  const bytt = (await (await en.POST(req("POST", admin), ctx(kanal.id))).json()) as { nyckel: string };
  const { GET } = await import("@/app/api/v1/kanal/produkter/route");
  assert.deepEqual([(await GET(nyckelanrop("/api/v1/kanal/produkter", nyckel))).status, (await GET(nyckelanrop("/api/v1/kanal/produkter", bytt.nyckel))).status], [401, 200]);
  assert.equal((await csv.GET(req("GET", designer), ctx(kanal.id))).status, 200);
  assert.equal((await csv.GET(req("GET", annan), ctx(kanal.id))).status, 404);
  assert.equal((await csv.GET(req("GET", saljare), ctx(kanal.id))).status, 401);
  assert.equal((await en.DELETE(req("DELETE", annan), ctx(kanal.id))).status, 404);
  assert.equal((await en.DELETE(req("DELETE", designer), ctx(kanal.id))).status, 403);
  await query("INSERT INTO orders (id, number, club_id, channel, customer, total_sek, status, token, company_id) VALUES ('o1', 'X-1', 'aik', $1, '{}', 0, 'mottagen', 't', 'craft')", [kanal.id]);
  const nej = await en.DELETE(req("DELETE", admin), ctx(kanal.id));
  assert.deepEqual([nej.status, ((await nej.json()) as { error: string }).error], [400, "Kanalen har ordrar. Stäng av den i stället."]);
  await query("DELETE FROM orders");
  assert.equal((await en.DELETE(req("DELETE", admin), ctx(kanal.id))).status, 200);
  assert.deepEqual((await query<{ action: string }>("SELECT action FROM audit_events WHERE action LIKE 'kanal%' ORDER BY id")).map((r) => r.action), ["kanal_ny", "kanal_andrad", "kanal_nyckel", "kanal_borttagen"]);
});

test("API-beskrivningen är öppen och nämner alla fält i flödet", async () => {
  const { GET } = await import("@/app/api/v1/kanal/openapi/route");
  const svar = await GET();
  assert.equal(svar.status, 200);
  const yaml = await svar.text();
  const a = await design("A");
  await produkt("p1", a.id);
  const { kanal } = await skapaKanal("craft", "flode", { namn: "Shop", alla: true }, "Elin");
  const [p] = (await kanalensFlode(kanal, BAS)).products;
  for (const falt of Object.keys(p)) assert.ok(yaml.includes(`\n        ${falt}: `), falt);
});
