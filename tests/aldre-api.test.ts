import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { accessToken, ACCESS_COOKIE } from "@/lib/access";
import { demoSparr, klubbSparr } from "@/lib/konto/aldreApi";
import { farSeAdress, farSeKlubb, glomEgnaKlubbar, klubbarIAdress, SERVER_RUBRIK, serverNyckel } from "@/lib/koppling/bildatkomst";
import { clubLink, LINK_COOKIE } from "@/lib/newwave/clubLink";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { laggTillKlubb } from "@/lib/register/klubbar";
import { stang, testdatabas, tomKonton } from "./hjalp";
import { inloggadSom } from "./konton";

/** De äldre API:erna (demon, klubbens egna sidor) och bilderna av ett bolags egna klubbar. */

const LOSEN = "sajtens-losenord-i-testet";
process.env.DEMO_PASSWORD = LOSEN;
let demo = "";
let egen = "";

before(async () => {
  await testdatabas();
  demo = `${ACCESS_COOKIE}=${await accessToken(LOSEN)}`;
});
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, club_registry CASCADE");
  await tomKonton();
  // En klubb som Merch Mechanics själv lagt till.
  egen = (await laggTillKlubb({ namn: "Provklubben" }, "u1", "manuell", undefined, "merch-mechanics")).id;
  glomEgnaKlubbar();
});
after(stang);

const req = (cookie?: string, rubriker: Record<string, string> = {}, adress = "http://localhost/api/v1/newwave/wordmark") => new Request(adress, { headers: { ...(cookie ? { cookie } : {}), ...rubriker } });
const lank = async (id: string) => `${LINK_COOKIE.club}=${id}.${new URL(await clubLink(id)).searchParams.get("k")}`;
const iNwg = async <T>(arbete: () => Promise<T>) => {
  const forut = process.env.NWG_MILJO;
  process.env.NWG_MILJO = "1";
  try {
    return await arbete();
  } finally {
    if (forut === undefined) delete process.env.NWG_MILJO;
    else process.env.NWG_MILJO = forut;
  }
};
const status = async (r: Promise<Response | null>) => (await r)?.status ?? 200;

test("demons API:er: sajtens lösenord räcker som förut, ett konto behöver rättigheten, och i New Waves miljö gäller bara kontot", async () => {
  assert.equal(await status(demoSparr(req())), 401);
  assert.equal(await status(demoSparr(req(demo))), 200);
  assert.equal(await status(demoSparr(req(await inloggadSom("designer")))), 200);
  const lasare = await inloggadSom("lasare");
  assert.equal(await status(demoSparr(req(lasare))), 403);
  assert.equal(await status(demoSparr(req(`${lasare}; ${demo}`))), 200, "den som har demons lösenord når demon också med ett konto");
  await iNwg(async () => {
    assert.equal(await status(demoSparr(req(demo))), 401);
    assert.equal(await status(demoSparr(req(`${lasare}; ${demo}`))), 403);
    assert.equal(await status(demoSparr(req(await inloggadSom("granskare")))), 200);
  });
});

test("en sajt utan lösenord är öppen lokalt men aldrig i New Waves miljö", async () => {
  delete process.env.DEMO_PASSWORD;
  try {
    assert.equal(await status(demoSparr(req())), 200);
    assert.equal(await status(demoSparr(req(await inloggadSom("lasare")))), 403);
    await iNwg(async () => assert.equal(await status(demoSparr(req())), 401));
  } finally {
    process.env.DEMO_PASSWORD = LOSEN;
  }
});

test("klubbens uppgifter: rätt roll, rätt bolag eller klubbens egen länk", async () => {
  const s = (cookie: string | undefined, id: string, o = { lank: true }) => status(klubbSparr(req(cookie), id, o));
  assert.equal(await s(undefined, "aik"), 401);
  assert.equal(await s(demo, "aik"), 200, "demon arbetar med de gemensamma klubbarna som förut");
  assert.equal(await s(demo, egen), 403, "men inte med ett bolags egen klubb");
  assert.equal(await s(await inloggadSom("designer"), "aik"), 200);
  assert.equal(await s(await inloggadSom("designer"), egen), 403, "ett annat bolags klubb");
  assert.equal(await s(await inloggadSom("designer", "merch-mechanics"), egen), 200);
  for (const roll of ["lasare", "saljare", "klubb"] as const) {
    const kaka = await inloggadSom(roll, "craft", roll === "lasare" ? [] : ["aik"]);
    assert.equal(await s(kaka, "aik"), 403, roll);
    assert.equal(await s(`${kaka}; ${demo}`, "aik"), 403, `${roll}: kontots rättighet går före lösenordet`);
  }
  // Klubbens personliga länk: bara den klubben, och bara där länken gäller.
  const aik = await lank("aik");
  assert.equal(await s(aik, "aik"), 200);
  assert.equal(await s(aik, "hammarby"), 401);
  assert.equal(await s(aik, "aik", { lank: false }), 401);
  assert.equal(await s(await lank(egen), egen), 200);
});

test("PUT på wordmarkets färger, butiken och profilen nekar fel roll och fel bolag innan något sparas", async () => {
  const adresser = [
    ["wordmark/club/[id]", (await import("@/app/api/v1/newwave/wordmark/club/[id]/route")).PUT],
    ["klubbprofil/[id]", (await import("@/app/api/v1/newwave/klubbprofil/[id]/route")).PUT],
    ["clubshop/[id]", (await import("@/app/api/v1/newwave/clubshop/[id]/route")).PUT],
  ] as const;
  const [lasare, craft] = [await inloggadSom("lasare"), await inloggadSom("designer")];
  for (const [namn, PUT] of adresser) {
    const svar = (id: string, cookie?: string) =>
      (PUT as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request(`http://localhost/api/v1/newwave/${namn.replace("[id]", id)}`, { method: "PUT", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: "{}" }), { params: Promise.resolve({ id }) }).then((r) => r.status);
    assert.equal(await svar("aik"), 401, namn);
    assert.equal(await svar("aik", lasare), 403, namn);
    assert.equal(await svar(egen, craft), 403, namn);
    assert.equal(await svar("aik", await lank("hammarby")), 401, `${namn} med en annan klubbs länk`);
  }
});

test("bilderna av ett bolags egen klubb: id:t räcker inte, inte heller med det gemensamma lösenordet", async () => {
  const se = async (cookie?: string, h: Record<string, string> = {}, id = egen) => farSeKlubb(req(cookie, h), id);
  assert.equal(await se(demo), false);
  assert.equal(await se(undefined), false);
  assert.equal(await se(await inloggadSom("admin")), false, "Craft ser inte Merch Mechanics klubb");
  const { SESSION_COOKIE } = await import("@/lib/poc/auth");
  assert.equal(await se(`${SESSION_COOKIE}=pahittad`), false);
  assert.equal(await se(await inloggadSom("lasare", "merch-mechanics")), true);
  assert.equal(await se(await inloggadSom("saljare", "merch-mechanics", [egen])), true);
  assert.equal(await se(await inloggadSom("saljare", "merch-mechanics", ["aik"])), false, "en säljare utan klubben");
  assert.equal(await se(undefined, { [SERVER_RUBRIK]: serverNyckel() }), true);
  // De gemensamma klubbarna syns som förut för den som nått sajten.
  assert.equal(await se(demo, {}, "aik"), true);
  assert.equal(await se(await inloggadSom("klubb", "craft", ["aik"]), {}, "aik"), true);
});

test("det publicerade fortsätter att synas i shoppen, och klubbens länk visar klubben", async () => {
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: "merch-mechanics" });
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ('p1', $1, $2, 'p1', 'plagg', 'T-shirt', 0, '{}', 'utkast')", [d.id, egen]);
  assert.equal(await farSeKlubb(req(demo), egen), false, "ett utkast");
  await query("UPDATE club_products SET status = 'publicerad'");
  assert.equal(await farSeKlubb(req(demo), egen), true);
  assert.equal(await farSeKlubb(req(await inloggadSom("admin")), egen), false, "ett annat bolags konto ser den ändå inte");
  await query("UPDATE club_products SET status = 'utkast'");
  const klubben = req(await lank(egen), {}, `http://localhost/api/v1/newwave/wordmark?c=${egen}&s=kapsel`);
  assert.equal(await farSeKlubb(klubben, egen), true);
});

test("klubben hittas i bildens adress, också i en mockup med ett wordmark i sig", async () => {
  assert.deepEqual(klubbarIAdress("/api/v1/newwave/wordmark?c=aik&s=kapsel"), ["aik"]);
  assert.deepEqual(klubbarIAdress(`/api/v1/newwave/mockup?p=x&l=${encodeURIComponent(`/api/v1/newwave/wordmark?c=${egen}`)}`), [egen]);
  assert.deepEqual(klubbarIAdress(`/api/v1/register/${egen}/logga`), [egen]);
  assert.deepEqual(klubbarIAdress("/craft/logga.png"), []);
  assert.equal(await farSeAdress(req(demo), `/api/v1/register/${egen}/logga`), false);
  assert.equal(await farSeAdress(req(demo), `/api/v1/newwave/mockup?l=${encodeURIComponent(`/api/v1/newwave/wordmark?c=${egen}`)}`), false);
  assert.equal(await farSeAdress(req(await inloggadSom("admin", "merch-mechanics")), `/api/v1/register/${egen}/logga`), true);
  const { GET } = await import("@/app/api/v1/register/[id]/logga/route");
  const svar = await (GET as unknown as (r: Request, c: unknown) => Promise<Response>)(req(demo, {}, `http://localhost/api/v1/register/${egen}/logga`), { params: Promise.resolve({ id: egen }) });
  assert.equal(svar.status, 404);
});
