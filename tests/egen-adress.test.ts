import "./hjalp";
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { accessToken, ACCESS_COOKIE } from "@/lib/access";
import { kontonKravs } from "@/lib/konto/kaka";
import { miljofel, producentsida } from "@/lib/miljo";
import { stang, testdatabas, tomKonton } from "./hjalp";
import { inloggadSom } from "./konton";

/** Den egna domänen (SITE_URL) i länkarna, och New Waves miljö: vem proxyn släpper in, och producenternas inloggning. */

process.env.SITE_URL = "https://klubb.exempel.se/";

before(testdatabas);
beforeEach(tomKonton);
afterEach(() => {
  delete process.env.NWG_MILJO;
  delete process.env.DEMO_PASSWORD;
});
after(stang);

const oppna = async (adress: string, cookie = "") => (await import("@/proxy")).proxy(new NextRequest(`https://klubb.exempel.se${adress}`, { headers: cookie ? { cookie } : {} }));
const plats = (r: Response) => new URL(r.headers.get("location") ?? "/slapptes-in", "https://klubb.exempel.se");

test("länkarna tar den inställda adressen, aldrig den som anropet påstår", async () => {
  const { publicOrigin } = await import("@/lib/origin");
  const { SITE } = await import("@/lib/newwave/site");
  assert.equal(SITE, "https://klubb.exempel.se");
  for (const rubriker of [{ host: "ond.exempel" }, { "x-forwarded-host": "ond.exempel", "x-forwarded-proto": "http" }, { host: "klubb.exempel.se" }] as Record<string, string>[])
    assert.equal(publicOrigin(new Request("https://klubb.exempel.se/api/v1/orders", { headers: rubriker })), "https://klubb.exempel.se", JSON.stringify(rubriker));
});

test("lokalt utan SITE_URL gäller adressen man öppnat, men aldrig X-Forwarded-Host", async () => {
  const { publicOrigin } = await import("@/lib/origin");
  delete process.env.SITE_URL;
  try {
    assert.equal(publicOrigin(new Request("http://localhost:3224/x", { headers: { host: "localhost:3224", "x-forwarded-host": "ond.exempel" } })), "http://localhost:3224");
  } finally {
    process.env.SITE_URL = "https://klubb.exempel.se/";
  }
});

test("fel i miljöns inställningar står i serverns logg vid starten", () => {
  assert.deepEqual(miljofel({ NODE_ENV: "production" }), []);
  assert.deepEqual(miljofel({ NODE_ENV: "production", NWG_MILJO: "1", SITE_URL: "https://klubb.exempel.se" }), []);
  assert.match(miljofel({ NODE_ENV: "production", NWG_MILJO: "1" })[0], /utan SITE_URL/);
  assert.match(miljofel({ SITE_URL: "klubb.exempel.se/logga-in" })[0], /bara adressen/);
});

test("New Waves miljö är stängd för den som inte är inloggad, också utan DEMO_PASSWORD och med demons lösenord", async () => {
  // Utanför New Waves miljö är en sajt utan lösenord öppen, som förut.
  assert.equal(plats(await oppna("/newwave/craft")).pathname, "/slapptes-in");
  process.env.NWG_MILJO = "1";
  assert.equal(plats(await oppna("/newwave/craft/oversikt")).pathname, "/konto/logga-in");
  assert.equal((await oppna("/api/v1/newwave/registry")).status, 401);
  process.env.DEMO_PASSWORD = "demolösenordet";
  const demo = `${ACCESS_COOKIE}=${await accessToken("demolösenordet")}`;
  assert.equal(plats(await oppna("/newwave/craft/oversikt", demo)).pathname, "/konto/logga-in");
  assert.equal((await oppna("/api/v1/newwave/registry", demo)).status, 401);
  assert.equal(plats(await oppna("/newwave/craft/oversikt", await inloggadSom("designer"))).pathname, "/slapptes-in");
});

test("New Waves miljö: serverns egna hämtningar släpps in med sin nyckel, och bara de", async () => {
  process.env.NWG_MILJO = "1";
  const { SERVER_RUBRIK, serverNyckel } = await import("@/lib/koppling/servern");
  const { bildSignatur } = await import("@/lib/koppling/bildatkomst");
  const hamta = async (nyckel: string) => (await (await import("@/proxy")).proxy(new NextRequest("https://klubb.exempel.se/api/v1/newwave/wordmark?c=aik", { headers: { [SERVER_RUBRIK]: nyckel } }))).status;
  assert.equal(await hamta(serverNyckel()), 200);
  // En signerad bildadress, som vem som helst kan få, är ingen servernyckel.
  assert.equal(await hamta(bildSignatur("p1", 1)), 401);
  assert.equal(await hamta("1"), 401);
});

test("New Waves miljö: stickeriet och tryckeriet når sin inloggning och sin kö utan personligt konto", async () => {
  process.env.NWG_MILJO = "1";
  for (const p of ["/logga-in", "/logga-in?roll=stickeri&next=%2Fproducent%2Fstickeri", "/producent", "/producent/stickeri", "/producent/tryckeri/filer/j1/x.pdf"]) {
    const r = await oppna(p);
    assert.deepEqual([r.status, plats(r).pathname], [200, "/slapptes-in"], p);
  }
  assert.ok(!producentsida("/producenten") && !producentsida("/logga-in-som"));
  // Kön och filerna frågar själva efter producentens inloggning.
  const { GET } = await import("@/app/producent/[producer]/filer/[jobId]/[name]/route");
  const svar = await GET(new Request("https://klubb.exempel.se/producent/stickeri/filer/j1/x.pdf"), { params: Promise.resolve({ producer: "stickeri", jobId: "j1", name: "x.pdf" }) });
  assert.equal(svar.status, 401);
  // Crafts gemensamma lösenord gäller inte där.
  assert.equal(kontonKravs(), true);
  const { roleFromRequest } = await import("@/lib/poc/auth");
  assert.equal(await roleFromRequest(new Request("https://klubb.exempel.se/", { headers: { cookie: "nw-poc-session=pahittad" } }), "craft"), null);
});

test("utan New Waves miljö är producenternas sidor bakom sajtens lösenord, som förut", async () => {
  process.env.DEMO_PASSWORD = "demolösenordet";
  assert.equal(plats(await oppna("/producent/stickeri")).pathname, "/newwave/las");
  assert.equal(kontonKravs(), false);
});

test("producentens gamla inloggning leder vidare med bara sökvägen, inte en adress ur anropet", async () => {
  const { GET } = await import("@/app/producent/[producer]/logga-in/route");
  const r = await GET(new NextRequest("http://0.0.0.0:8080/producent/tryckeri/logga-in", { headers: { host: "ond.exempel" } }), { params: Promise.resolve({ producer: "tryckeri" }) });
  assert.deepEqual([r.status, r.headers.get("location")], [303, "/logga-in?roll=tryckeri&next=%2Fproducent%2Ftryckeri"]);
});
