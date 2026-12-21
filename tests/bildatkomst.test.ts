import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { bildSignatur, farSeDesign, farSeProdukt, SERVER_RUBRIK, serverNyckel } from "@/lib/koppling/bildatkomst";
import { andraKanal, skapaKanal } from "@/lib/koppling/kanaler";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Bildadresserna bär bara ett id: varje bild kontrollerar bolaget och om produkten är publicerad. */

process.env.INTERSPORT_API_KEY = "butikens-nyckel-i-testet";
process.env.DEMO_PASSWORD = "sajtens-losenord-i-testet";
const U = "http://localhost/api/v1/nwg/tryck/x.png";

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, kanaler CASCADE");
  await tomKonton();
});
after(stang);

async function produkt(id: string, designId: string, status: string, club = "aik") {
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ($1, $2, $3, $1, 'plagg', 'T-shirt', 0, '{}', $4)", [id, designId, club, status]);
  return { id, designId, status };
}

test("bolaget ser allt sitt, andra bolag inget, och säljare och klubbar bara det publicerade", async () => {
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const [ute, utkast] = [await produkt("ute", d.id, "publicerad"), await produkt("utkast", d.id, "utkast", "hammarby")];
  const far = async (h: Record<string, string>, adress = U) => [await farSeProdukt(new Request(adress, { headers: h }), ute), await farSeProdukt(new Request(adress, { headers: h }), utkast)];
  assert.deepEqual(await far({}), [false, false], "utan inloggning");
  assert.deepEqual(await far({ cookie: await inloggadSom("designer") }), [true, true]);
  assert.deepEqual(await far({ cookie: await inloggadSom("saljare") }), [true, false]);
  assert.deepEqual(await far({ cookie: await inloggadSom("admin", "merch-mechanics") }), [false, false], "ett annat bolag");
  // Butikens nyckel och en kanals nyckel: bara det publicerade, och kanalen bara sina kampanjer.
  assert.deepEqual(await far({ "x-api-key": "butikens-nyckel-i-testet" }), [true, false]);
  const { kanal, nyckel } = await skapaKanal("craft", "flode", { namn: "Shoppen", designer: [d.id] }, "Elin");
  const tom = await skapaKanal("craft", "flode", { namn: "Tom" }, "Elin");
  assert.deepEqual(await far({ "x-api-key": nyckel! }), [true, false]);
  assert.deepEqual(await far({ authorization: `Bearer ${tom.nyckel}` }), [false, false]);
  await andraKanal(kanal.id, "craft", { aktiv: false });
  assert.deepEqual(await far({ "x-api-key": nyckel! }), [false, false]);
  // En signerad adress gäller en produkt, tills den går ut.
  assert.deepEqual(await far({}, `${U}?n=${encodeURIComponent(bildSignatur("utkast", 1))}`), [false, true]);
  assert.deepEqual(await far({}, `${U}?n=${encodeURIComponent(bildSignatur("utkast", -1))}`), [false, false]);
  assert.deepEqual(await far({ [SERVER_RUBRIK]: serverNyckel() }), [true, true]);
  assert.deepEqual(await far({ [SERVER_RUBRIK]: "1" }), [false, false]);
});

test("kampanjens konstverk: andra än bolaget ser det bara på en klubb med en publicerad produkt", async () => {
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await produkt("ute", d.id, "publicerad", "aik");
  await produkt("utkast", d.id, "utkast", "hammarby");
  const far = async (h: Record<string, string>) => [await farSeDesign(new Request(U, { headers: h }), d.id, "aik"), await farSeDesign(new Request(U, { headers: h }), d.id, "hammarby")];
  assert.deepEqual(await far({}), [false, false]);
  assert.deepEqual(await far({ cookie: await inloggadSom("granskare") }), [true, true]);
  assert.deepEqual(await far({ cookie: await inloggadSom("klubb") }), [true, false]);
  assert.deepEqual(await far({ cookie: await inloggadSom("admin", "merch-mechanics") }), [false, false]);
  assert.deepEqual(await far({ "x-api-key": "butikens-nyckel-i-testet" }), [true, false]);
});

test("förhandsbilden med namn: öppen väg, men bara med inloggning eller butikens nyckel", async () => {
  const { isOpen } = await import("@/lib/access");
  assert.ok(isOpen("/api/v1/halsduk/personlig"), "proxyn släpper fram anropet till routen");
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await produkt("ute", d.id, "publicerad");
  const { GET } = await import("@/app/api/v1/halsduk/personlig/route");
  const hamta = async (h: Record<string, string>) => (await GET(new Request("http://localhost/api/v1/halsduk/personlig?cp=ute&namn=ELLA", { headers: h }))).status;
  assert.equal(await hamta({}), 404);
  assert.equal(await hamta({ cookie: await inloggadSom("admin", "merch-mechanics") }), 404);
  // Med butikens nyckel går frågan vidare till stickeriets kontroll (som säger nej: produkten är inte en halsduk).
  assert.equal(await hamta({ "x-api-key": "butikens-nyckel-i-testet" }), 400);
});

test("New Waves miljö: sajtens lösenord räcker inte till bilderna", async () => {
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const ute = await produkt("ute", d.id, "publicerad");
  const { ACCESS_COOKIE, accessToken } = await import("@/lib/access");
  const req = new Request(U, { headers: { cookie: `${ACCESS_COOKIE}=${await accessToken(process.env.DEMO_PASSWORD!)}` } });
  const forut = process.env.NWG_MILJO;
  try {
    delete process.env.NWG_MILJO;
    assert.equal(await farSeProdukt(req, ute), true);
    process.env.NWG_MILJO = "1";
    assert.equal(await farSeProdukt(req, ute), false);
  } finally {
    if (forut === undefined) delete process.env.NWG_MILJO;
    else process.env.NWG_MILJO = forut;
  }
});
