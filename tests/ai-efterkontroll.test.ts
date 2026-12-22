import "./hjalp";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { oversikt } from "@/components/poc/craft/socialaOversikt";
import { aiKontakt, egenAiKontakt, glomAiBolag, sattAiKontakt, sattBolagsMarkning } from "@/lib/ai/bolag";
import { MARKNING_STANDARD, paSpraket } from "@/lib/ai/lage";
import { isBlockedBot } from "@/lib/bots";
import { designExport } from "@/lib/export";
import { aiBilderna, createDrafts, draftImage, garmentPhotos, getDraft, koUtkast, scenePhotos, setDraftStatus } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { filmLage } from "@/lib/poc/film";
import { FOTON_FRAN, filmKoLage, fotonFor, korFilmKo } from "@/lib/poc/fotoko";
import { gammalt, gorOmMaterial } from "@/lib/poc/gammalt";
import { __sattTransport, skickaKlubbmejl } from "@/lib/poc/klubbmejl";
import { aiBildFormat, godkannMaterial } from "@/lib/poc/material";
import { hasFfmpeg } from "@/lib/scarfFilm";
import { aiBild, stadaFiler, tomMaterial, utkast, UTAN_SERVER } from "./aihjalp";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Efterkontrollen av AI-märkningen och klubbmaterialet: det som gäller över tid och mellan delarna (krav 5.2, 8.2–8.4). */

process.env.KLUBBFOTON = "0";
const KLUBB = "asa-if";

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await tomMaterial();
  await query("DELETE FROM ai_lage");
  glomAiBolag();
});
after(async () => {
  __sattTransport(null);
  await query("DELETE FROM ai_lage");
  await stadaFiler();
  await stang();
});

/** Rutan där två bilder skiljer sig tydligt, och hur många mörka och ljusa punkter den första har i den. */
async function andradRuta(a: Buffer, b: Buffer) {
  const [x, y] = await Promise.all([a, b].map((d) => sharp(d).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  const { width: W, height: H } = x.info;
  let [x0, y0, x1, y1] = [W, H, -1, -1];
  for (let i = 0; i < W * H; i++) {
    if ([0, 1, 2].reduce((s, k) => s + Math.abs(x.data[i * 3 + k] - y.data[i * 3 + k]), 0) < 90) continue;
    const [px, py] = [i % W, Math.floor(i / W)];
    [x0, y0, x1, y1] = [Math.min(x0, px), Math.min(y0, py), Math.max(x1, px), Math.max(y1, py)];
  }
  let [morka, ljusa] = [0, 0];
  for (let py = y0; py <= y1; py++)
    for (let px = x0; px <= x1; px++) {
      const p = [0, 1, 2].map((k) => x.data[(py * W + px) * 3 + k]);
      if (Math.max(...p) < 110) morka++;
      if (Math.min(...p) > 200) ljusa++;
    }
  return { W, H, w: x1 - x0 + 1, h: y1 - y0 + 1, x0, y0, morka, ljusa };
}

test("märkningen går att läsa i varje format: en platta med text, innanför kanten och stor nog", async () => {
  const d = await utkast();
  await aiBild(d);
  for (const kind of ["story", "inlagg", "kvadrat", "banner", "affisch"] as const) {
    await sattBolagsMarkning("craft", { placering: "i" }, "test");
    const med = await draftImage(d, kind, UTAN_SERVER);
    await sattBolagsMarkning("craft", { placering: "under" }, "test");
    const r = await andradRuta(med, await draftImage(d, kind, UTAN_SERVER));
    assert.ok(r.w > 0, `${kind}: märkningen syns`);
    assert.ok(r.x0 > 0 && r.y0 > 0 && r.x0 + r.w < r.W && r.y0 + r.h < r.H, `${kind}: hel, innanför kanten`);
    assert.ok(r.h >= Math.min(r.W, r.H) * 0.025, `${kind}: ${r.h} punkter hög i ${r.W} × ${r.H}`);
    assert.ok(r.w >= r.h * 2.5 && r.w <= r.W * 0.8, `${kind}: ${r.w} × ${r.h}`);
    assert.ok(r.morka > r.ljusa && r.ljusa > 40, `${kind}: ljus text på mörk platta (${r.ljusa} av ${r.morka})`);
  }
});

test("tyska klubbar: standardmärkningen står på tyska, bolagets egen text står kvar", () => {
  assert.deepEqual(paSpraket(MARKNING_STANDARD, "de"), { ...MARKNING_STANDARD, text: "KI-generiertes Bild" });
  assert.deepEqual(paSpraket(MARKNING_STANDARD, "sv"), MARKNING_STANDARD);
  assert.equal(paSpraket({ ...MARKNING_STANDARD, text: "Gjord med AI" }, "de").text, "Gjord med AI");
});

test("adressen för frågor om AI: serverns visas till klubben men sparas inte som bolagets egen", async () => {
  const fore = process.env.AI_KONTAKT;
  process.env.AI_KONTAKT = "ai@exempel.se";
  try {
    assert.deepEqual([await aiKontakt("craft"), await egenAiKontakt("craft")], ["ai@exempel.se", null]);
    await sattAiKontakt("craft", "fraga@exempel.se", "test");
    assert.deepEqual([await aiKontakt("craft"), await egenAiKontakt("craft"), await aiKontakt("merch-mechanics")], ["fraga@exempel.se", "fraga@exempel.se", "ai@exempel.se"]);
  } finally {
    if (fore === undefined) delete process.env.AI_KONTAKT;
    else process.env.AI_KONTAKT = fore;
  }
});

test("nyhetsbrevets bilder stoppas inte som en bot, resten av sidorna gör det som förut", () => {
  for (const ua of [null, "python-requests/2.32", "Java/17"]) {
    assert.equal(isBlockedBot("/api/v1/material/nyckel/produkt-a.jpg", ua), false, `${ua}`);
    assert.equal(isBlockedBot("/newwave/craft/utskick", ua), true, `${ua}`);
  }
});

test("filmen: en ny märkning klipper om den, också den som är delad efter att mejlet gått", { skip: !(await hasFfmpeg()) && "ffmpeg saknas" }, async () => {
  const d = await utkast();
  await aiBild(d, "miljo", `#${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0")}`);
  assert.equal(await korFilmKo({ max: 1 }), 1);
  assert.equal((await filmLage(d)).finns, true);
  const lage = async () => filmKoLage([(await getDraft(d.id, null))!], await fotonFor([d]));
  assert.deepEqual(await lage(), { klubbar: 1, klara: 1 });
  await sattBolagsMarkning("craft", { text: `Gjord med AI ${Date.now() % 1000}` }, "test");
  assert.equal((await filmLage(d)).finns, false, "märkningen är inklippt i filmen");
  assert.deepEqual(await lage(), { klubbar: 1, klara: 0 }, "kön minns inte den gamla filmen som klar");
  await setDraftStatus(d.id, "skickat", null);
  const iKo = async () => (await koUtkast(FOTON_FRAN, { medDeladFilm: true })).map((x) => x.id);
  assert.deepEqual(await iKo(), []);
  await godkannMaterial(d.id, "film", "u1");
  assert.deepEqual([await iKo(), (await koUtkast(FOTON_FRAN)).map((x) => x.id)], [[d.id], []], "bara filmkön tar med den skickade");
});

test("mejlet: byts en AI-bild medan mejlet byggs går det inte ut", async () => {
  const MILJO = { RESEND_API_KEY: "prov", KLUBBMEJL_FROM: "Prov <prov@exempel.se>", KLUBBMEJL_SEND: "1" };
  const fore = Object.fromEntries(Object.keys(MILJO).map((k) => [k, process.env[k]]));
  Object.assign(process.env, MILJO);
  let skickade = 0;
  __sattTransport(async () => (skickade++, { sent: true, id: "x" }) as never);
  const d = await utkast();
  await aiBild(d);
  await godkannMaterial(d.id, aiBildFormat("miljo", d.products[0].id), "u1");
  // Produktens bild hämtas från en server som byter AI-bilden innan den svarar.
  await query("UPDATE poc_content_drafts SET products = jsonb_set(products, '{0,mockupUrl}', '\"/api/v1/prov.jpg\"') WHERE id = $1", [d.id]);
  const jpg = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#ccc" } }).jpeg().toBuffer();
  let bytt = false;
  const server = createServer(async (_, res) => {
    if (!bytt) {
      bytt = true;
      await aiBild(d, "miljo", "#553311");
    }
    res.writeHead(200, { "Content-Type": "image/jpeg" }).end(jpg);
  });
  await new Promise<void>((klar) => server.listen(0, "127.0.0.1", klar));
  try {
    const svar = await skickaKlubbmejl(d.id, { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, cookie: "" }, "craft");
    assert.deepEqual([bytt, svar.skickat, svar.skal, skickade], [true, false, "ai inte godkänt", 0]);
    assert.equal((await getDraft(d.id, null))?.status, "utkast");
  } finally {
    server.close();
    __sattTransport(null);
    for (const [k, v] of Object.entries(fore)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

test("Gör om: går det inte att göra om står AI-bilden kvar", async () => {
  const d0 = await utkast({ klubb: KLUBB });
  await createDrafts(d0.designId, [KLUBB], { origin: "https://exempel.se" });
  const d = (await getDraft(d0.id, "craft"))!;
  await aiBild(d);
  await query("UPDATE poc_scene_photos SET nyckel = 'gammal' WHERE club_product_id = $1", [d.products[0].id]);
  assert.equal((await gammalt([d])).get(d.id)!.aiBilder.length, 1);
  const opts = { origin: "https://exempel.se", nyaTexter: false, vem: { id: "u1", namn: "Prov" }, companyId: "craft" };
  await query("ALTER TABLE poc_content_drafts ADD CONSTRAINT prov_stopp CHECK (shop_url <> 'https://stopp.exempel.se/intersport/asa-if')");
  try {
    await assert.rejects(gorOmMaterial([d], { ...opts, origin: "https://stopp.exempel.se" }));
    assert.equal((await aiBilderna([d])).get(d.id)!.length, 1);
  } finally {
    await query("ALTER TABLE poc_content_drafts DROP CONSTRAINT prov_stopp");
  }
  assert.deepEqual(await gorOmMaterial([d], opts), { gjorda: 1, aiBilder: 1 });
});

test("äldre utkast utan sparad identitet: ett nytt namn i registret syns som gammalt", async () => {
  const d = await utkast({ klubb: KLUBB });
  assert.equal(d.identitet, undefined);
  assert.deepEqual((await gammalt([d])).get(d.id)!.skal, []);
  await query("UPDATE poc_content_drafts SET club_name = 'Åsa Idrottsförening' WHERE id = $1", [d.id]);
  assert.deepEqual((await gammalt([(await getDraft(d.id, "craft"))!])).get(d.id)!.skal, ["Klubbens namn är ändrat"]);
});

test("steg 6: bara klubbar vars mejl väntar räknas, och länken går till designen där de finns", async () => {
  const a = await utkast({ klubb: KLUBB });
  const b = await utkast();
  const skickad = await utkast({ designId: b.designId });
  await aiBild(b);
  await aiBild(skickad);
  await setDraftStatus(skickad.id, "skickat", null);
  const o = (await oversikt([a.designId, b.designId], { bolag: "craft" }))!;
  assert.deepEqual([o.attGodkanna, o.granska], [1, b.designId]);
  assert.equal(o.items.find((i) => i.clubId === b.clubId)!.draft!.designId, b.designId);
  assert.equal((await oversikt([a.designId], { bolag: "craft" }))!.granska, null);
});

test("exporten: AI-bilderna bär märkningen också synligt, som när de laddas ner var för sig", async () => {
  const d = await utkast();
  await aiBild(d, "miljo", "#BBDDEE");
  const bild = async () => {
    const zip = await JSZip.loadAsync((await designExport(d.designId, "craft"))!.zip);
    return zip.file(/ai-bild-i-miljo\.jpg$/)[0].async("nodebuffer");
  };
  const i = await bild();
  await sattBolagsMarkning("craft", { placering: "under" }, "test");
  const r = await andradRuta(i, await bild());
  assert.ok(r.w > 200 && r.y0 > r.H * 0.8, "märkningen står nere till vänster");
  assert.deepEqual([(await scenePhotos([d.products[0].id])).size, (await garmentPhotos([d.products[0].id])).size], [1, 0]);
});
