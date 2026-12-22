import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { bild, godkann, hamtaKorning, korOmgang, listaKorningar, skapaKorning, zip } from "@/lib/bildmallar/korning";
import { hamtaMall, listaMallar, nyMall, sparaMall, taBortMall } from "@/lib/bildmallar/mallar";
import type { Yta } from "@/lib/bildmallar/motor";
import { pocClub } from "@/lib/poc/build";
import { query } from "@/lib/poc/db";
import { stadaBilder } from "./bildmapp";
import { stang, testdatabas } from "./hjalp";

/** Bildmallarna i databasen och en mall för många klubbar (krav 16.8–16.9): undantag, godkännande och export. */

before(testdatabas);
beforeEach(async () => {
  await stadaBilder();
  await query("TRUNCATE image_templates, image_runs, image_results CASCADE");
});
after(async () => {
  await stadaBilder();
  await stang();
});

const KLUBB = "aik-friidrott";
const foto = () => sharp({ create: { width: 900, height: 1200, channels: 3, background: { r: 236, g: 234, b: 230 } } }).jpeg().toBuffer();
const yta = (o: Partial<Yta> = {}): Yta => ({ id: "brost", etikett: "Bröstet", yta: { quad: [[0.4, 0.3], [0.6, 0.3], [0.6, 0.45], [0.4, 0.45]] }, metod: "tryck", mork: false, mjuk: true, motiv: "marke", ...o });

test("mallen: sparas med fotot, ytorna kontrolleras, ändrade ytor gör den till ett utkast igen", async () => {
  const m = await nyMall({ companyId: "craft", namn: "Hoodie fram", typ: "studio", foto: await foto(), ytor: [yta()] }, "test");
  assert.deepEqual([m.bredd, m.hojd, m.status], [900, 1200, "utkast"]);
  assert.equal((await listaMallar("craft")).length, 1);
  assert.equal(await hamtaMall(m.id, "mm"), null, "ett annat bolag ser inte mallen");
  await assert.rejects(nyMall({ companyId: "craft", namn: "Fel", typ: "studio", foto: await foto(), ytor: [yta({ id: "Ö Ö" })] }, "test"));
  await assert.rejects(nyMall({ companyId: "craft", namn: "Fel", typ: "studio", foto: Buffer.from("inte ett foto"), ytor: [yta()] }, "test"), /JPEG/);
  assert.equal((await sparaMall(m.id, "craft", { status: "godkand" }))?.status, "godkand");
  assert.equal((await sparaMall(m.id, "craft", { ytor: [yta({ metod: "brodyr" })] }))?.status, "utkast");
  assert.equal(await taBortMall(m.id, "mm"), false);
  assert.equal(await taBortMall(m.id, "craft"), true);
});

test("körningen: klubbarna ritas i omgångar, det som saknas blir undantag, och bara godkända bilder exporteras", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  const m = await nyMall({ companyId: "craft", namn: "Hoodie fram", typ: "studio", foto: await foto(), ytor: [yta()] }, "test");
  const id = await skapaKorning("craft", m.id, {}, [KLUBB, "finns-inte-klubb", KLUBB, "Ogiltig id!"], "test");
  const forst = await hamtaKorning(id, "craft");
  assert.deepEqual(forst?.clubIds, [KLUBB, "finns-inte-klubb"], "dubbletter och ogiltiga id:n sorteras bort");
  assert.equal(forst?.kvar, 2);
  assert.equal(await hamtaKorning(id, "mm"), null, "ett annat bolag ser inte körningen");

  const r = await korOmgang(id, "craft");
  assert.deepEqual(r, { ritade: 2, kvar: 0 });
  assert.deepEqual(await korOmgang(id, "craft"), { ritade: 0, kvar: 0 });
  const k = (await hamtaKorning(id, "craft"))!;
  const aik = k.resultat.find((x) => x.clubId === KLUBB)!;
  const saknas = k.resultat.find((x) => x.clubId === "finns-inte-klubb")!;
  assert.equal(aik.harBild, true);
  assert.equal(saknas.status, "undantag");
  assert.deepEqual(saknas.skal, ["Klubben finns inte i registret."]);
  assert.equal(saknas.harBild, false);

  // Bilden i fotots format och i ett av formaten.
  const png = await bild(id, "craft", KLUBB);
  assert.deepEqual([(await sharp(png!).metadata()).width, (await sharp(png!).metadata()).height], [900, 1200]);
  const kvadrat = await bild(id, "craft", KLUBB, "kvadrat");
  assert.equal((await sharp(kvadrat!).metadata()).width, 2160);
  assert.equal(await bild(id, "craft", "finns-inte-klubb"), null);

  // Ingenting är godkänt: exporten är tom. En bild med undantag godkänns bara uttryckligen.
  assert.equal(Object.values((await JSZip.loadAsync((await zip(id, "craft", ["kvadrat"]))!)).files).filter((f) => !f.dir).length, 0);
  const godkanda = await godkann(id, "craft", "test", aik.status === "klar" ? { alla: true } : { clubIds: [KLUBB] });
  assert.equal(godkanda, 1);
  assert.equal(await godkann(id, "craft", "test", { clubIds: ["finns-inte-klubb"] }), 0, "utan bild finns inget att godkänna");
  assert.equal(await godkann(id, "mm", "test", { alla: true }), 0);

  const z = await JSZip.loadAsync((await zip(id, "craft", ["webbshop", "story"]))!);
  const filer = Object.values(z.files).filter((f) => !f.dir).map((f) => f.name).sort();
  assert.equal(filer.length, 2);
  assert.ok(filer.every((f) => f.startsWith("aik-friidrott/hoodie-fram-")), filer.join(", "));
  const story = await sharp(await z.file(filer.find((f) => f.includes("story"))!)!.async("nodebuffer")).metadata();
  assert.deepEqual([story.width, story.height], [2160, 3840]);

  const lista = await listaKorningar("craft");
  assert.equal(lista.length, 1);
  assert.deepEqual([Number(lista[0].antal), Number(lista[0].godkanda), Number(lista[0].undantag)], [2, 1, 1]);
});

test("en körning utan design ger undantag för wordmarket i stället för en bild", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  const m = await nyMall({ companyId: "craft", namn: "Tröja", typ: "person", foto: await foto(), ytor: [yta({ motiv: "wordmark" })] }, "test");
  const id = await skapaKorning("craft", m.id, {}, [KLUBB], "test");
  await korOmgang(id, "craft");
  const [r] = (await hamtaKorning(id, "craft"))!.resultat;
  assert.deepEqual([r.status, r.harBild, r.skal], ["undantag", false, ["Ingen design är vald för wordmarket."]]);
});

test("ett wordmark ritas för klubben och hamnar på ytan", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  const m = await nyMall({ companyId: "craft", namn: "Tröja", typ: "studio", foto: await foto(), ytor: [yta({ motiv: "wordmark" })] }, "test");
  const id = await skapaKorning("craft", m.id, { wordmark: "kapsel" }, [KLUBB], "test");
  await korOmgang(id, "craft");
  const [r] = (await hamtaKorning(id, "craft"))!.resultat;
  assert.deepEqual([r.status, r.harBild, r.skal], ["klar", true, []]);
});
