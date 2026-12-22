import "./hjalp";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { oppnaLarm } from "@/lib/koppling/larm";
import { skapaKanal } from "@/lib/koppling/kanaler";
import { korAvlasning } from "@/lib/nwg/avlasning";
import { glomPaus, sattPaus } from "@/lib/nwg/paus";
import { begar, korBegarda, stamAvKatalogen, stil } from "@/lib/nwg/stil";
import { shopOversikt } from "@/lib/oversikt/shoppar";
import { pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { stang, testdatabas, tomKonton } from "./hjalp";

/**
 * Läget tillbaka från New Wave, mot en låtsasserver på den egna datorn: en gång om dygnet läses katalogen, skillnaden
 * syns i översikten, och en sändning får högst fyra försök också när de görs vid olika tillfällen.
 */

let server: Server;
let katalog: string[] = [];
/** Butikernas egna kataloger, när de skiljer sig: null går inte att läsa. */
let butiker: Record<string, string[] | null> = {};
/** Körs medan katalogen läses. */
let medan: (() => Promise<void>) | null = null;
let svar: { status: number; huvud?: Record<string, string> }[] = [];
let sedda: string[] = [];

before(async () => {
  await testdatabas();
  server = createServer((req, res) => {
    req.resume();
    req.on("end", async () => {
      const ut = (status: number, kropp: unknown, huvud = {}) => res.writeHead(status, { "content-type": "application/json", ...huvud }).end(JSON.stringify(kropp));
      if (req.url === "/token") return ut(200, { access_token: "token", expires_in: 3600 });
      sedda.push(`${req.method} ${req.url!.split("?")[0]}`);
      const s = svar.shift();
      if (s) return ut(s.status, { detail: "Tillfälligt fel" }, s.huvud);
      const butik = new URL(req.url!, "http://x").searchParams.get("shop") ?? "";
      const lista = butik in butiker ? butiker[butik] : katalog;
      await medan?.();
      if (!lista) return ut(404, { detail: "Butiken finns inte" });
      if (req.url!.startsWith("/catalog/products")) return ut(200, { totalPages: 1, items: lista.map((styleId) => ({ styleId, hierarchy: { club: { id: "klubb1" } } })) });
      ut(200, { ok: true });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const bas = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { NWG_TOKEN_URL: `${bas}/token`, NWG_MERCH_URL: bas, NWG_CLIENT_SECRET: "x", NWG_SEND: "1" });
  await stil("finns-inte");
});
beforeEach(async () => {
  [katalog, svar, sedda, butiker, medan] = [[], [], [], {}, null];
  glomPaus();
  delete process.env.NWG_AVLASNING;
  await query("TRUNCATE designs, club_products, nwg_styles, nwg_lag, nwg_anrop, koppling_lage, larm, kanaler CASCADE");
  await tomKonton();
});
after(async () => {
  await new Promise((r) => setTimeout(r, 200));
  server.close();
  server.closeAllConnections();
  await stang();
});

const SKUER = pocCatalog().map((c) => c.sku);

/** En uppladdad produkt som är påslagen enligt vår tabell, med ett känt id hos New Wave. */
async function uppladdad(n: number, designId: string, o: { aktiv?: boolean } = {}) {
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ($1, $2, 'aik', $3, 'plagg', 'T-shirt', 299, $4, 'publicerad')", [
    `p${n}`,
    designId,
    SKUER[n],
    JSON.stringify({ kind: "plagg", club: { id: "aik", name: "AIK" }, product: { baseId: "nwg-1" } }),
  ]);
  await query(
    `INSERT INTO nwg_styles (club_product_id, referens, produktnummer, club_id, design_id, status, prepared_at, version, sent_at, sent_finger, fingeravtryck, aktiv, aktiv_at, style_id)
     VALUES ($1, 'klubb-1', $2, 'aik', $3, 'förberedd', now(), 99, now() - interval '1 hour', 'f', 'f', $4, now() - interval '1 hour', $5)`,
    [`p${n}`, `341001${n}`, designId, o.aktiv ?? true, `stil-${n}`],
  );
}

test("en produkt som är avstängd hos New Wave fast den är på hos oss kräver åtgärd i översikten", async () => {
  assert.equal(await korAvlasning(), false, "utan uppladdade produkter görs inget anrop");
  assert.equal(sedda.length, 0);
  const d = await insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await uppladdad(1, d.id);
  await uppladdad(2, d.id);
  await uppladdad(3, d.id, { aktiv: false });
  // Bara den första syns i katalogen; den tredje är avstängd på båda ställena.
  katalog = ["stil-1"];
  const nu = Date.now();
  assert.equal(await korAvlasning(nu), true);
  assert.deepEqual(sedda, ["GET /catalog/products"]);
  const { rader } = await shopOversikt({ bolag: "craft" });
  const av = Object.fromEntries(rader.map((r) => [r.clubProductId, r]));
  assert.deepEqual([av.p1.hosNw?.aktiv, av.p2.hosNw?.aktiv, av.p3.hosNw?.aktiv], [true, false, false]);
  assert.notEqual(av.p1.lage, "åtgärd");
  assert.equal(av.p2.lage, "åtgärd");
  assert.match(av.p2.skal.join(" "), /New Wave/);
  assert.equal(av.p3.lage, "avpublicerad");
  // En gång om dygnet, och aldrig när den är avstängd.
  assert.equal(await korAvlasning(nu + 60_000), false);
  process.env.NWG_AVLASNING = "av";
  assert.equal(await korAvlasning(nu + 25 * 3600_000), false);
  delete process.env.NWG_AVLASNING;
  katalog = ["stil-1", "stil-2"];
  assert.equal(await korAvlasning(nu + 25 * 3600_000), true);
  assert.notEqual((await shopOversikt({ bolag: "craft" })).rader.find((r) => r.clubProductId === "p2")!.lage, "åtgärd");
});

test("en butik som inte går att läsa stoppar inte de andra, och en ändring under läsningen flaggas inte", async () => {
  const craft = await insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const merch = await insertDesign({ name: "Merchs", source: { type: "ordmall", template: "kapsel" }, companyId: "merch-mechanics" });
  await uppladdad(1, craft.id);
  await uppladdad(2, merch.id);
  await uppladdad(3, craft.id);
  await skapaKanal("merch-mechanics", "newwave", { namn: "Merchs butik", butikId: "merchbutiken", alla: true }, "Elin");
  await query("UPDATE nwg_styles SET data = jsonb_build_object('shop', jsonb_build_object('shopId', $1::text)) WHERE club_product_id = 'p2'", ["merchbutiken"]);
  butiker = { merchbutiken: null };
  // Medan katalogen läses stänger någon av p3 hos New Wave.
  medan = async () => {
    await query("UPDATE nwg_styles SET aktiv = false, aktiv_at = clock_timestamp() WHERE club_product_id = 'p3'");
  };
  katalog = ["stil-1", "stil-3"];
  assert.equal(await korAvlasning(), true);
  const lage = async (id: string) => (await stil(id))?.hosNw;
  assert.deepEqual([(await lage("p1"))?.skiljer, await lage("p2"), (await lage("p3"))?.skiljer], [false, undefined, false]);
  medan = null;

  // "Stäm av": bara det egna bolagets produkter och butiker, och den andra butiken nämns aldrig.
  sedda = [];
  await query("UPDATE nwg_styles SET aktiv = true WHERE club_product_id = 'p3'");
  katalog = ["stil-1", "stil-2"];
  await query("INSERT INTO nwg_lag (club_id, team_id, team_name, league_id, league_name) VALUES ('aik', 'klubb1', 'AIK', 'liga1', 'Ligan') ON CONFLICT DO NOTHING");
  const mitt = await stamAvKatalogen("craft");
  assert.deepEqual([mitt.uppladdade, mitt.stammer, mitt.saknas.map((r) => r.clubProductId), mitt.olasta, mitt.okanda], [2, 1, ["p3"], [], []]);
  assert.equal(sedda.length, 1);
  const deras = await stamAvKatalogen("merch-mechanics");
  assert.deepEqual([deras.uppladdade, deras.stammer, deras.olasta], [1, 1, ["merchbutiken"]], "stil-2 syntes i den gemensamma butiken");
  katalog = [];
  assert.deepEqual([(await stamAvKatalogen("merch-mechanics")).uppladdade, (await lage("p2"))?.aktiv], [0, true], "det senast lästa läget står kvar");
});

test("en begäran som väntat på New Waves väntetid släpps inte som gammal", async () => {
  const d = await insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await uppladdad(1, d.id);
  await begar({ bolag: "craft", ids: ["p1"] }, "av");
  await query("UPDATE nwg_styles SET begard_at = now() - interval '25 hours'");
  await sattPaus("api", 3600_000);
  await korBegarda();
  assert.equal((await query("SELECT 1 FROM nwg_styles WHERE begard = 'av'")).length, 1, "ligger kvar medan vi väntar");
  assert.equal(sedda.length, 0);
  // Väntetiden är just ute: begäran görs.
  await query("UPDATE koppling_lage SET varde = jsonb_build_object('till', (extract(epoch FROM now()) * 1000)::bigint - 60000) WHERE nyckel = 'nwg-paus:api'");
  glomPaus();
  await korBegarda();
  assert.deepEqual(sedda, ["PUT /styles/klubb-1/3410011/active"]);
  // Utan någon väntetid släpps en gammal begäran, som förut.
  await query("TRUNCATE koppling_lage");
  await begar({ bolag: "craft", ids: ["p1"] }, "pa");
  await query("UPDATE nwg_styles SET begard_at = now() - interval '25 hours'");
  sedda = [];
  await korBegarda();
  assert.equal(sedda.length, 0);
});

test("en sändning får fyra försök sammanlagt och blir sedan ett larm", async () => {
  const d = await insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await uppladdad(1, d.id);
  // Första körningen: New Wave ber oss vänta i en kvart. Ett försök är gjort, och inget mer görs.
  svar = [{ status: 429, huvud: { "retry-after": "900" } }];
  assert.equal((await begar({ bolag: "craft", ids: ["p1"], vem: "Elin" }, "av")).begarda, 1);
  await korBegarda();
  assert.equal(sedda.length, 1);
  const [r] = await query<{ forsok: number; s: string; begard: string }>("SELECT forsok, extract(epoch FROM nasta_at - now()) AS s, begard FROM nwg_styles WHERE club_product_id = 'p1'");
  assert.deepEqual([r.forsok, r.begard], [1, "av"]);
  assert.ok(Number(r.s) > 890, "nästa försök kommer först när väntetiden är ute");
  await korBegarda();
  assert.equal(sedda.length, 1, "kön vilar");
  // Väntetiden är ute, och felet fortsätter: tre försök till, sedan läggs det fram.
  await query("TRUNCATE koppling_lage");
  glomPaus();
  await query("UPDATE nwg_styles SET nasta_at = now()");
  svar = Array.from({ length: 10 }, () => ({ status: 503, huvud: { "retry-after": "0.05" } }));
  await korBegarda();
  assert.equal(sedda.length, 4);
  assert.deepEqual((await query("SELECT begard FROM nwg_styles WHERE club_product_id = 'p1'"))[0], { begard: null });
  const { larm } = await oppnaLarm("craft");
  assert.equal(larm.length, 1);
  assert.match(larm[0].text, /^Avstängning hos New Wave gick inte igenom efter 4 försök/);
  assert.equal((await oppnaLarm("merch-mechanics")).larm.length, 0);
  assert.equal((await query("SELECT 1 FROM nwg_anrop WHERE vem = 'Elin' AND anledning = 'Avstängning'")).length, 4);
  // Den som begär om det, och det går: larmet stängs av sig självt.
  svar = [];
  await begar({ bolag: "craft", ids: ["p1"] }, "av");
  await korBegarda();
  assert.equal((await oppnaLarm("craft")).larm.length, 0);
});
