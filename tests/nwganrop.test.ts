import "./hjalp";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { anropsCsv, anropslogg, iSammanhang, loggaAnrop, loggenSkriven, rensaAnropslogg, vagUr } from "@/lib/nwg/anropslogg";
import { NwgFel, nwgGet, nwgPutStyle, nwgSetActive } from "@/lib/nwg/client";
import { glomPaus, pausKvar, pausTill, sattPaus } from "@/lib/nwg/paus";
import { query } from "@/lib/poc/db";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/**
 * Anropen till New Wave mot en låtsasserver på den egna datorn: högst fyra försök per sändning, väntetiden som sparas och
 * gäller alla anrop också efter en omstart, och loggen utan hemligheter.
 */

const HEMLIGHET = "testets-hemlighet-som-aldrig-far-synas";
type Svar = { status: number; huvud?: Record<string, string>; kropp?: unknown };
let server: Server;
/** Svaren som de följande API-anropen får, i tur och ordning. Slut: 200. */
let svar: Svar[] = [];
let sedda: { metod: string; url: string }[] = [];

before(async () => {
  await testdatabas();
  server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const ut = (s: Svar) => res.writeHead(s.status, { "content-type": "application/json", "x-correlation-id": `kor-${sedda.length}`, ...s.huvud }).end(JSON.stringify(s.kropp ?? {}));
      if (req.url === "/token") return ut({ status: 200, kropp: { access_token: "hemlig-token-123456", expires_in: 3600 } });
      sedda.push({ metod: req.method!, url: req.url! });
      ut(svar.shift() ?? { status: 200, kropp: { ok: true } });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const bas = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { NWG_TOKEN_URL: `${bas}/token`, NWG_MERCH_URL: bas, NWG_CLIENT_SECRET: HEMLIGHET, NWG_SEND: "1" });
  await query("SELECT 1");
});
beforeEach(async () => {
  svar = [];
  sedda = [];
  glomPaus();
  await loggenSkriven();
  await query("TRUNCATE nwg_anrop, koppling_lage");
});
after(async () => {
  await loggenSkriven();
  server.close();
  server.closeAllConnections();
  await stang();
});

const formular = () => {
  const f = new FormData();
  f.append("data", JSON.stringify({ hemligt: "innehållet står aldrig i loggen" }));
  return f;
};
const rader = async () => {
  // Raderna skrivs i bakgrunden, så att loggen aldrig håller upp ett anrop.
  await loggenSkriven();
  return (await anropslogg("craft")).rader;
};

test("högst fyra försök per anrop, sedan läggs felet fram", async () => {
  svar = Array.from({ length: 10 }, () => ({ status: 503, huvud: { "retry-after": "0.05" }, kropp: { detail: "Tillfälligt fel" } }));
  await assert.rejects(nwgPutStyle("klubb-1", "3410010", formular(), { dryRun: true }), (e: NwgFel) => e.status === 503 && e.igen);
  assert.equal(sedda.length, 4);
  sedda = [];
  await assert.rejects(nwgGet("/garments?page=1"), /503/);
  assert.equal(sedda.length, 4);
  // En sändning som redan har två misslyckade försök bakom sig får två till.
  sedda = [];
  const raknare = { kvar: 2 };
  await assert.rejects(nwgSetActive("klubb-1", "3410010", false, raknare), /503/);
  assert.deepEqual([sedda.length, raknare.kvar], [2, 0]);
  // Ett nej från New Wave görs aldrig om.
  svar = [{ status: 422, kropp: { errors: ["Fel färg"] } }];
  sedda = [];
  await assert.rejects(nwgPutStyle("klubb-1", "3410010", formular(), { dryRun: true }), (e: NwgFel) => e.status === 422 && !e.igen);
  assert.equal(sedda.length, 1);
});

test("väntetiden från New Wave gäller alla anrop, också över en minut och efter en omstart", async () => {
  svar = [{ status: 429, huvud: { "retry-after": "900" } }];
  await assert.rejects(nwgPutStyle("klubb-1", "3410010", formular(), { dryRun: true }), (e: NwgFel) => e.igen && (e.pausMs ?? 0) > 890_000);
  assert.equal(sedda.length, 1);
  await assert.rejects(nwgGet("/garments"), (e: NwgFel) => e.vilar === true && /vänta till \d\d[:.]\d\d/.test(e.message));
  assert.equal(sedda.length, 1, "inget anrop gjordes");
  // Efter en omstart finns bara det som är sparat.
  glomPaus();
  assert.ok((await pausKvar("api")) > 890_000);
  await assert.rejects(nwgGet("/garments"), (e: NwgFel) => e.vilar === true);
  assert.equal(sedda.length, 1);
  assert.equal(await pausKvar("bild"), 0, "bildvärden är en annan värd");
  // En kortare väntetid förkortar inte den längre.
  await sattPaus("api", 1000);
  assert.ok((await pausKvar("api")) > 890_000);
  assert.match((await pausTill("api")) ?? "", /\d\d:\d\d/);
  // Åtta timmar är åtta timmar; ett orimligt datum blir högst ett dygn.
  await sattPaus("api", 8 * 3600_000);
  assert.ok((await pausKvar("api")) > 7.9 * 3600_000);
  await sattPaus("api", 400 * 24 * 3600_000);
  assert.ok((await pausKvar("api")) <= 24 * 3600_000);
});

test("en kort väntetid väntas ut och anropet görs om", async () => {
  svar = [{ status: 429, huvud: { "retry-after": "1" } }];
  const fran = Date.now();
  await Promise.all([nwgGet("/a"), nwgGet("/b")]);
  assert.ok(Date.now() - fran >= 900);
  assert.equal(sedda.length, 3);
});

test("loggen: väg, svarskod, korrelations-id och vem, men aldrig nycklar eller innehåll", async () => {
  svar = [{ status: 422, kropp: { detail: `Nekad ${HEMLIGHET}` } }];
  await iSammanhang({ vem: "Elin", anledning: "Kontroll", companyId: "craft", clubProductId: "cp-1" }, () => assert.rejects(nwgPutStyle("klubb-1", "3410010", formular(), { dryRun: true })));
  await iSammanhang({ companyId: "merch-mechanics" }, () => nwgGet("/bara-merch"));
  await nwgGet("/garments?page=1");
  const r = await rader();
  assert.deepEqual(r.map((x) => [x.metod, x.vag, x.status]), [["GET", "/garments?page=1", 200], ["PUT", "/styles/klubb-1/3410010?dryRun=true", 422]]);
  const put = r[1];
  assert.deepEqual([put.vem, put.anledning, put.clubProductId], ["Elin", "Kontroll", "cp-1"]);
  assert.match(put.korrelation ?? "", /^kor-/);
  const allt = JSON.stringify(await query("SELECT * FROM nwg_anrop"));
  for (const h of [HEMLIGHET, "hemlig-token", "innehållet står aldrig"]) assert.ok(!allt.includes(h), h);
  assert.equal((await anropslogg("craft", { urval: "fel" })).antal, 1);
  assert.equal((await anropslogg("craft", { sok: "GARMENTS" })).antal, 1);
  assert.equal((await anropslogg("merch-mechanics", { sok: "bara-merch" })).antal, 1);
  assert.match(anropsCsv(r), /PUT;\/styles\/klubb-1/);
  assert.equal(vagUr("https://x.se/a?api_key=abc&page=1"), "/a?api_key=***&page=1");

  await query("UPDATE nwg_anrop SET at = now() - interval '91 days' WHERE vag LIKE '/styles%'");
  assert.equal(await rensaAnropslogg(), 1);
});

test("loggen står i den ordning svaren kom, också när många rader skrivs på en gång", async () => {
  const vagar = Array.from({ length: 60 }, (_, i) => `/anrop/${i}`);
  for (const v of vagar) loggaAnrop({ mal: "api", metod: "GET", url: `https://x.exempel.se${v}`, status: 200, ms: 1 });
  await loggenSkriven();
  const r = (await anropslogg("craft", { limit: 100 })).rader.reverse();
  assert.deepEqual(r.map((x) => x.vag), vagar);
  assert.deepEqual(r.map((x) => x.at), r.map((x) => x.at).sort(), "tiden är när svaret kom");
});

test("loggens route: bara personalen, och aldrig ett annat bolags rader", async () => {
  await tomKonton();
  await iSammanhang({ companyId: "craft" }, () => nwgGet("/crafts"));
  await rader();
  const { GET } = await import("@/app/api/v1/craft/nwg/anrop/route");
  const hamta = async (kaka: string, fraga = "") => GET(new Request(`http://localhost/api/v1/craft/nwg/anrop${fraga}`, { headers: { cookie: kaka } }));
  assert.equal((await hamta("")).status, 401);
  assert.equal((await hamta(await inloggadSom("saljare"))).status, 401);
  assert.equal(((await (await hamta(await inloggadSom("designer"))).json()) as { antal: number }).antal, 1);
  assert.equal(((await (await hamta(await inloggadSom("admin", "merch-mechanics"))).json()) as { antal: number }).antal, 0);
  const csv = await hamta(await inloggadSom("admin"), "?format=csv");
  assert.match(csv.headers.get("content-disposition") ?? "", /anrop-new-wave-.*\.csv/);
  assert.match(await csv.text(), /\/crafts/);
});
