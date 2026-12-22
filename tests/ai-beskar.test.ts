import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { POST as beskar } from "@/app/api/v1/craft/innehall/beskar/route";
import { glomAiBolag, sattBolagsMarkning } from "@/lib/ai/bolag";
import { arAiMarkt } from "@/lib/ai/markning";
import { treBildMarkt } from "@/lib/nwg/trebild";
import { beskarAiBild } from "@/lib/poc/beskar";
import { aiBilderna, createDrafts, getDraft, setDraftStatus } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { gammalt, korGammaltKo } from "@/lib/poc/gammalt";
import { aiBildFormat, aiVantar, godkannandenFor, godkannMaterial, utanAttVisas } from "@/lib/poc/material";
import { loadFile, saveFile } from "@/lib/store";
import { aiBild, bildfil, kaka, stadaFiler, tomMaterial, utkast } from "./aihjalp";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** AI-bilder som beskärs för hand (5.5.1), 3D-bildernas synliga märkning (5.2) och material som görs om av sig självt (8.3). */

process.env.KLUBBFOTON = "0";
const KLUBB = "asa-if";
const URL_FIL = (url: string) => url.split("/").pop()!;

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await tomMaterial();
  await query("DELETE FROM ai_lage");
  glomAiBolag();
  delete process.env.MATERIAL_AUTO;
});
after(async () => {
  delete process.env.MATERIAL_AUTO;
  await query("DELETE FROM ai_lage");
  await stadaFiler();
  await stang();
});

/** En AI-bild som är röd uppe till vänster och blå i övrigt, så att utsnittet går att känna igen. */
async function tvafargad(produkt: string): Promise<string> {
  const rod = await sharp({ create: { width: 512, height: 768, channels: 3, background: "#DD2222" } }).png().toBuffer();
  const { url } = await saveFile(await sharp({ create: { width: 1024, height: 1536, channels: 3, background: "#2222DD" } }).composite([{ input: rod, left: 0, top: 0 }]).jpeg({ quality: 90 }).toBuffer(), "jpg");
  await query("UPDATE poc_scene_photos SET url = $2 WHERE club_product_id = $1", [produkt, url]);
  return url;
}

test("beskär: delen man valt blir hela bilden, i samma mått och med AI-uppgiften kvar", async () => {
  const d = await utkast();
  await aiBild(d);
  const id = d.products[0].id;
  const fore = await tvafargad(id);
  const efter = await beskarAiBild("miljo", id, fore, { x: 0, y: 0, del: 0.5 });
  assert.ok(efter && efter !== "bytt" && efter !== fore);
  const bild = (await loadFile(URL_FIL(efter)))!.data;
  const { width, height } = await sharp(bild).metadata();
  const { channels } = await sharp(bild).stats();
  assert.deepEqual([width, height, await arAiMarkt(bild)], [1024, 1536, "ai"]);
  assert.ok(channels[0].mean > 200 && channels[2].mean < 60, "bara den röda delen");
  assert.equal(await loadFile(URL_FIL(fore)), null, "den gamla filen ligger inte kvar");
  // Utsnittet hålls inom bilden, också när hörnet pekar utanför.
  const hornet = await beskarAiBild("miljo", id, efter, { x: 1, y: 1, del: 0.4 });
  assert.equal((await sharp((await loadFile(URL_FIL(hornet as string)))!.data).metadata()).width, 1024);
});

test("beskär: godkännandet faller, och en bild som bytts under tiden skrivs inte över", async () => {
  const d = await utkast();
  await aiBild(d);
  const id = d.products[0].id;
  const fore = await tvafargad(id);
  await godkannMaterial(d.id, aiBildFormat("miljo", id), "u1");
  assert.deepEqual((await aiVantar([d])).get(d.id), []);
  const efter = (await beskarAiBild("miljo", id, fore, { x: 0.2, y: 0.2, del: 0.6 })) as string;
  assert.deepEqual((await aiVantar([d])).get(d.id), [aiBildFormat("miljo", id)], "måste ses igen");
  assert.equal(await beskarAiBild("miljo", id, fore, { x: 0, y: 0, del: 0.6 }), "bytt");
  assert.equal((await aiBilderna([d])).get(d.id)![0].url, efter);
  assert.equal(await beskarAiBild("plagg", id, fore, { x: 0, y: 0, del: 0.6 }), null, "ingen sådan bild");
});

test("beskär: fel roll, fel bolag, för liten del och en bytt bild nekas", async () => {
  const d = await utkast();
  const url = await aiBild(d);
  const anrop = async (cookie: string, extra: object = {}, utsnitt: object = { x: 0, y: 0, del: 0.6 }) =>
    (await beskar(new Request("http://prov/", { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify({ clubProductId: d.products[0].id, slag: "miljo", bild: url, utsnitt, ...extra }) }))).status;
  const designer = await kaka("designer");
  assert.equal(await anrop(""), 401);
  assert.equal(await anrop(await kaka("klubb")), 401);
  assert.equal(await anrop(await kaka("saljare")), 401);
  assert.equal(await anrop(await kaka("designer", "merch-mechanics")), 404);
  assert.equal(await anrop(designer, {}, { x: 0, y: 0, del: 0.1 }), 400);
  assert.equal(await anrop(designer, { bild: "/api/v1/files/en-annan.jpg" }), 409);
  assert.equal((await aiBilderna([d])).get(d.id)![0].url, url, "inget är ändrat");
  assert.equal(await anrop(designer), 200);
  const [h] = await query("SELECT company_id, vem FROM design_events WHERE handelse = 'ai_bild_beskuren'");
  assert.deepEqual([h.company_id, h.vem], ["craft", "Prov designer"]);
});

test("3D-bilden: märkt synligt med sin egen text när märkningen står i bilden, och alltid i filens uppgifter", async () => {
  const d = await utkast();
  const url = await bildfil("#EEEEEE", 1000, 1000);
  const morka = async (b: Buffer) => {
    const { data } = await sharp(b).extract({ left: 0, top: 800, width: 600, height: 200 }).greyscale().raw().toBuffer({ resolveWithObject: true });
    return data.filter((v) => v < 110).length;
  };
  const i = (await treBildMarkt(d, url))!;
  await sattBolagsMarkning("craft", { placering: "under" }, "test");
  const under = (await treBildMarkt(d, url))!;
  assert.ok((await morka(i)) > 2000, "plattan syns");
  assert.equal(await morka(under), 0, "inget i bilden");
  for (const b of [i, under]) {
    assert.equal(await arAiMarkt(b), "komposit");
    assert.match((await sharp(b).metadata()).xmp!.toString("utf8"), /3D/);
  }
  assert.equal(await treBildMarkt(d, "/api/v1/files/finns-inte.jpg"), null);
});

test("ett format för alla klubbar: AI-texter och ogodkända AI-bilder kräver att någon sett dem", () => {
  const miljo = [aiBildFormat("miljo", "cp-1")];
  const plagg = [aiBildFormat("plagg", "cp-1")];
  const [egen, skriven] = [{ ai: undefined }, { ai: { model: "m", costSek: 0, at: "" } }] as unknown as Parameters<typeof utanAttVisas>[1][];
  assert.deepEqual([utanAttVisas("texter", egen, []), utanAttVisas("texter", skriven, []), utanAttVisas("nyhetsbrev", skriven, [])], [true, false, false]);
  assert.deepEqual([utanAttVisas("story", egen, miljo), utanAttVisas("story", egen, []), utanAttVisas("film", egen, plagg), utanAttVisas("produktbilder", egen, miljo)], [false, true, false, true]);
});

const ORIGIN = "https://exempel.se";
async function fardigt() {
  const d0 = await utkast({ klubb: KLUBB, pris: 299 });
  await createDrafts(d0.designId, [KLUBB], { origin: ORIGIN });
  return (await getDraft(d0.id, "craft"))!;
}
const pris = async (id: string) => (await getDraft(id, null))!.products[0].priceSek;

test("av sig självt: avstängt som standard, på görs gammalt material om och godkännandet faller", async () => {
  const d = await fardigt();
  await godkannMaterial(d.id, "nyhetsbrev", "u1");
  await query("UPDATE club_products SET price_sek = 349 WHERE id = $1", [d.products[0].id]);
  assert.equal((await godkannandenFor([d])).godkant.get(d.id)?.has("nyhetsbrev"), true);
  assert.equal(await korGammaltKo({ origin: ORIGIN, nu: true }), null);
  assert.equal(await pris(d.id), 299);
  process.env.MATERIAL_AUTO = "1";
  assert.equal(await korGammaltKo({ origin: ORIGIN, nu: true }), 1);
  const efter = (await getDraft(d.id, "craft"))!;
  assert.equal(efter.products[0].priceSek, 349);
  assert.deepEqual((await gammalt([efter])).get(d.id)!.skal, []);
  assert.equal((await godkannandenFor([efter])).godkant.get(d.id)?.has("nyhetsbrev") ?? false, false, "priset i brevet är nytt: måste godkännas igen");
  assert.equal(await korGammaltKo({ origin: ORIGIN, nu: true }), 0, "inget kvar att göra");
  assert.equal(await korGammaltKo({ origin: ORIGIN }), null, "högst var tionde minut");
});

test("av sig självt: skickade utkast och texter som någon skrivit rörs inte", async () => {
  process.env.MATERIAL_AUTO = "1";
  const skickad = await fardigt();
  await query("UPDATE club_products SET price_sek = 349 WHERE id = $1", [skickad.products[0].id]);
  await setDraftStatus(skickad.id, "skickat", null);
  assert.equal(await korGammaltKo({ origin: ORIGIN, nu: true }), 0);
  await setDraftStatus(skickad.id, "utkast", null);
  await query("UPDATE poc_content_drafts SET ai = '{\"model\":\"m\",\"costSek\":0,\"at\":\"2026-12-22T00:00:00Z\"}' WHERE id = $1", [skickad.id]);
  assert.equal(await korGammaltKo({ origin: ORIGIN, nu: true }), 0, "AI-texten nämner det gamla priset: en person väljer");
  assert.equal(await pris(skickad.id), 299);
});
