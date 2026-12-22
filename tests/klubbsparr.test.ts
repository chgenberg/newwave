import "./hjalp";
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { GET as klubblistan } from "@/app/api/v1/craft/clubs/route";
import { GET as oversiktenExcel } from "@/app/api/v1/craft/oversikt/excel/route";
import { accessToken, ACCESS_COOKIE } from "@/lib/access";
import { KAKA, kontoNyckel } from "@/lib/konto/kaka";
import { iPortalen } from "@/lib/konto/sparr";
import { bytBolag, sattAnvandarensKlubbar, sattKlubbar, sattRoll, skapaAnvandare, skapaSession, taBortUrBolag } from "@/lib/konto/repo";
import type { Roll } from "@/lib/konto/roller";
import { lasSessionskaka, sessionskaka } from "@/lib/konto/token";
import { listDrafts } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { proxy } from "@/proxy";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Konton med klubbspärr (säljare, partner, klubb) når bara portalen och sina klubbar, och klubblistan och Excel-filen kräver rätt roll. */

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  process.env.DEMO_PASSWORD = "demolösenordet";
});
afterEach(() => {
  delete process.env.DEMO_PASSWORD;
  delete process.env.KONTON;
});
after(stang);

async function kaka(roll: Roll | null, bolag = "craft", klubbar: string[] = []) {
  const u = await skapaAnvandare({ email: `${roll ?? "ingen"}@exempel.se` });
  if (roll) await sattRoll(u.id, bolag, roll);
  if (klubbar.length) await sattAnvandarensKlubbar(u.id, bolag, klubbar);
  const s = await skapaSession(u.id, "lank", bolag);
  return { id: u.id, cookie: `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}` };
}
const till = (adress: string, cookie = "") => proxy(new NextRequest(`http://localhost:3000${adress}`, { headers: cookie ? { cookie } : {} }));
const plats = (r: Response) => new URL(r.headers.get("location") ?? "http://x/-").pathname;

test("adresserna ett klubbkonto når: portalen, kontot, exporten och de egna klubbarnas bilder", () => {
  const ingen = new URLSearchParams();
  for (const p of ["/portal", "/portal/ordrar/b2b-1", "/konto", "/api/v1/b2b/ordrar/excel"]) assert.ok(iPortalen(p, ingen, []), p);
  for (const p of ["/newwave/craft", "/newwave/klubbar/aik", "/portalen", "/api/v1/craft/clubs", "/api/v1/newwave/registry", "/newwave"]) assert.equal(iPortalen(p, ingen, ["aik"]), false, p);
  assert.ok(iPortalen("/api/v1/craft/designs/ds-1/mockup", new URLSearchParams({ c: "aik" }), ["aik"]));
  assert.ok(iPortalen("/api/v1/craft/halsduk", new URLSearchParams({ c: "aik" }), ["aik"]));
  assert.equal(iPortalen("/api/v1/craft/designs/ds-1/mockup", new URLSearchParams({ c: "djurgarden" }), ["aik"]), false);
});

test("proxyn: klubben skickas till portalen, och API:erna svarar 403", async () => {
  const klubb = await kaka("klubb", "craft", ["aik"]);
  assert.equal((await till("/portal", klubb.cookie)).status, 200);
  const sida = await till("/newwave/klubbar", klubb.cookie);
  assert.equal(sida.status, 307);
  assert.equal(plats(sida), "/portal");
  assert.equal((await till("/api/v1/newwave/registry", klubb.cookie)).status, 403);
  assert.equal((await till("/api/v1/craft/mockup?c=aik", klubb.cookie)).status, 200);
  assert.equal((await till("/api/v1/craft/mockup?c=annan", klubb.cookie)).status, 403);
  for (const roll of ["saljare", "partner"] as const) assert.equal((await till("/api/v1/craft/clubs", (await kaka(roll)).cookie)).status, 403, roll);
});

test("proxyn: personalen, läsaren och den med demots lösenord når sajten som förut", async () => {
  assert.equal((await till("/api/v1/newwave/registry", (await kaka("designer")).cookie)).status, 200);
  assert.equal((await till("/newwave/craft/oversikt", (await kaka("lasare")).cookie)).status, 200);
  const demo = `${ACCESS_COOKIE}=${await accessToken("demolösenordet")}`;
  assert.equal((await till("/api/v1/newwave/registry", demo)).status, 200);
  assert.equal((await till("/newwave/klubbar", `${(await kaka("klubb")).cookie}; ${demo}`)).status, 200, "klubbkonto med demots lösenord");
  assert.equal((await till("/api/v1/newwave/registry")).status, 401);
  assert.equal(plats(await till("/newwave/craft")), "/newwave/las");
  assert.equal(plats(await till("/portal")), "/konto/logga-in", "portalen är bara för den med konto");
  process.env.KONTON = "pa";
  assert.equal(plats(await till("/newwave/craft")), "/konto/logga-in");
  assert.equal(plats(await till("/newwave")), "/newwave/las");
});

test("proxyn: en borttagen användares kaka öppnar ingenting", async () => {
  const u = await kaka("designer");
  await taBortUrBolag(u.id, "craft");
  assert.equal((await till("/api/v1/newwave/registry", u.cookie)).status, 401, "sessionen är borta");
});

test("proxyn: en ändrad roll och ett byte av bolag gäller från nästa sida", async () => {
  const u = await kaka("designer");
  assert.equal((await till("/newwave/craft", u.cookie)).status, 200);
  await sattRoll(u.id, "craft", "klubb");
  assert.equal(plats(await till("/newwave/craft", u.cookie)), "/portal");
  assert.equal((await till("/api/v1/newwave/registry", u.cookie)).status, 403, "API:erna följer sidan");
  // Klubb i Craft och designer i Merch Mechanics: efter bytet når kontot dashboarden direkt.
  await sattRoll(u.id, "merch-mechanics", "designer");
  assert.ok(await bytBolag(lasSessionskaka(kontoNyckel(), u.cookie.split("=").slice(1).join("="))!.id, "merch-mechanics"));
  assert.equal((await till("/newwave/craft", u.cookie)).status, 200);
  assert.equal((await till("/api/v1/newwave/registry", u.cookie)).status, 200);
});

test("klubblistan: bara personalen, och bara bolagets klubbar", async () => {
  delete process.env.DEMO_PASSWORD;
  const hamta = async (cookie = "") => klubblistan(new Request("http://localhost/api/v1/craft/clubs", { headers: { cookie } }));
  assert.equal((await hamta()).status, 401);
  for (const roll of ["klubb", "partner", "saljare", "lasare"] as const) assert.equal((await hamta((await kaka(roll)).cookie)).status, 401, roll);
  const { cookie } = await kaka("designer");
  const alla = ((await (await hamta(cookie)).json()) as { clubs: string[][] }).clubs;
  assert.ok(alla.length > 100);
  await sattKlubbar("craft", [alla[3][0], alla[7][0]]);
  const egna = ((await (await hamta(cookie)).json()) as { clubs: string[][] }).clubs;
  assert.deepEqual(egna.map((r) => r[0]).sort(), [alla[3][0], alla[7][0]].sort());
  const mm = ((await (await hamta((await kaka("granskare", "merch-mechanics")).cookie)).json()) as { clubs: string[][] }).clubs;
  assert.equal(mm.length, alla.length, "det andra bolaget har ingen lista och når alla");
});

test("översikten som Excel: säljaren spärras, den utan inloggning nekas och läsaren får sitt bolags fil", async () => {
  const hamta = async (cookie = "") => oversiktenExcel(new Request("http://localhost/api/v1/craft/oversikt/excel?period=30", { headers: { cookie } }));
  assert.equal((await hamta()).status, 401);
  assert.equal((await hamta((await kaka("saljare", "craft", ["aik"])).cookie)).status, 403);
  assert.equal((await hamta((await kaka("klubb")).cookie)).status, 401);
  assert.equal((await hamta((await kaka("lasare")).cookie)).status, 200);
});

test("säljarens klubbar väljs i databasfrågan före gränsen", async () => {
  await listDrafts({ bolag: "craft", limit: 1 }); // skapar tabellen i en tom databas
  await query("DELETE FROM poc_content_drafts");
  const d = await insertDesign({ name: "Prov", source: { type: "ordmall", template: "stadion" }, companyId: "craft" });
  for (let i = 0; i < 6; i++)
    await query("INSERT INTO poc_content_drafts (id, design_id, design_name, club_id, club_name, shop_url, products, texts, mail, updated_at) VALUES ($1, $2, 'Prov', $3, $3, '', '[]', '{}', '{}', now() + ($4 || ' minutes')::interval)", [`cd-sparr-${i}`, d.id, i === 0 ? "egen-klubb" : `annan-${i}`, String(i)]);
  assert.deepEqual((await listDrafts({ bolag: "craft", limit: 3, klubbar: ["egen-klubb"] })).map((u) => u.clubId), ["egen-klubb"], "den äldsta, som annars hamnar utanför gränsen");
  assert.deepEqual(await listDrafts({ bolag: "craft", klubbar: [] }), []);
  assert.deepEqual(await listDrafts({ bolag: "merch-mechanics", klubbar: ["egen-klubb"] }), []);
  await query("DELETE FROM poc_content_drafts");
});
