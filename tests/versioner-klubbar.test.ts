import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { POST } from "@/app/api/v1/craft/designs/[id]/version/route";
import { nwgBaser, nwgFarg, nwgMotorId, nwgNr, nwgZoner } from "@/lib/nwg/bas";
import { designensNamnval, produkternasNamnval, sparaNamnval } from "@/lib/namn/val";
import { granskaZon, granskningsnyckel } from "@/lib/nwg/granska";
import { clubProductDrafts, type GarmentSpec, godkandaUtkast, pocClub, readSpec } from "@/lib/poc/build";
import { baseProduct, pocCatalog } from "@/lib/poc/catalog";
import { createDrafts, listDrafts } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { havStopp, medHavning } from "@/lib/poc/havStopp";
import { sparaJustering } from "@/lib/poc/justering";
import { type ClubProductDraft, insertDesign, listClubProducts, setClubProducts, upsertClubProducts } from "@/lib/poc/store";
import type { Design } from "@/lib/poc/types";
import { ersattIShopparna, nyVersion, versionensKlubbar } from "@/lib/poc/versioner";
import { stang, testdatabas, tomKonton } from "./hjalp";
import { inloggadSom } from "./konton";

/** Versionerna i shopparna (krav 4.4): ytan, justeringen, färgen, stoppet, priserna, texterna och klubbarna följer med. */

process.env.NWG_GRANSKA = "0";
const [A, B] = ["aik-friidrott", "hammarby-if-ff"];

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, design_events CASCADE");
  await query("DELETE FROM nwg_granskningar").catch(() => null);
});
after(stang);

const spec = (p: { spec: Record<string, unknown> }) => readSpec(p.spec) as GarmentSpec;
const wordmark = () => insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
const bild = (farg: string) =>
  sharp({ create: { width: 400, height: 200, channels: 4, background: farg } })
    .png()
    .toBuffer();

/** Klubbar som finns i registret på den här datorn: den första är A om den finns. */
async function klubbar(): Promise<string[]> {
  const ut: string[] = [];
  for (const id of [A, B, "djurgardens-if", "ifk-goteborg", "malmo-ff", "spanga-is-fk"]) if (await pocClub(id)) ut.push(id);
  return ut;
}

/** Ett av New Waves plagg vars ytor (motorns namn) alla finns, med en färg där de går att visa. */
function plaggMed(ytor: string[]) {
  for (const p of pocCatalog().filter((x) => x.kind === "plagg")) {
    const base = baseProduct(p);
    if (!base || !nwgBaser().some(({ bas }) => bas.id === base.id)) continue;
    const har = nwgZoner(nwgNr(base.id)).map(nwgMotorId);
    if (ytor.every((y) => har.includes(y))) return { sku: p.sku, nr: nwgNr(base.id) };
  }
  return null;
}

/** En publicerad produkt i en bestämd yta, som när trycket hade flyttats dit första gången. */
async function iYtan(d: Design, klubb: string, sku: string, yta: string, mer: Parameters<typeof clubProductDrafts>[3] = {}) {
  const [u] = await clubProductDrafts(d, [klubb], [sku], { ...mer, behall: { [sku]: { garment: mer.colors?.[sku] ?? "#111111", zone: yta, klubbfarger: ["#111111", "#FFFFFF"] } } });
  if (!u || spec(u).print.zone !== yta || !godkandaUtkast([u]).ok.length) return null;
  return (await upsertClubProducts([{ ...u, status: "publicerad" } as ClubProductDraft]))[0];
}

test("lägre ytan, höger bröst och höger ärm ligger kvar i den nya versionen, med justeringen", async (t) => {
  const finns = await klubbar();
  if (!nwgBaser().length || !finns.length) return t.skip("New Waves sortiment eller klubbarna finns inte här");
  let provade = 0;
  for (const yta of ["vanster-rek", "hoger", "hoger-rek", "arm", "arm-hoger", "rygg"]) {
    const v1 = await wordmark();
    let p: Awaited<ReturnType<typeof iYtan>> = null;
    // Alla färger har inte foton från alla sidor: första plagget och färgen där ytan går att trycka.
    for (const x of pocCatalog().filter((y) => y.kind === "plagg")) for (const c of x.colors ?? []) p ??= await iYtan(v1, finns[0], x.sku, yta, { colors: { [x.sku]: c.hex } });
    if (!p) continue;
    const j = await sparaJustering(p.id, "craft", { skala: 0.8, x: 0.2 });
    const v2 = await nyVersion(v1.id, "craft", { source: { type: "ordmall", template: "hjalmen" } });
    const r = (await ersattIShopparna(v1.id, v2!.id, "craft"))!;
    assert.deepEqual([r.publicerade, r.borttagna, r.stoppade.length], [1, 1, 0], yta);
    const [ny] = await listClubProducts({ bolag: "craft", designId: v2!.id });
    assert.equal(spec(ny).print.zone, yta);
    assert.match(ny.mockupUrl, new RegExp(`[?&]z=${yta}(&|$)`));
    assert.equal(spec(ny).product.garment, spec(p).product.garment);
    if ("product" in j && !r.omjusteras) assert.deepEqual(spec(ny).print.justering, { skala: 0.8, x: 0.2 }, `justeringen på ${yta}`);
    provade++;
  }
  assert.ok(provade >= 3, `bara ${provade} ytor provade`);
});

test("två klubbar med samma plagg behåller var sin färg, yta, sitt pris i kronor och euro och sina texter", async (t) => {
  const finns = await klubbar();
  const plagg = plaggMed(["brost", "vanster"]);
  if (!plagg || finns.length < 2) return t.skip("New Waves sortiment eller två klubbar finns inte här");
  const farger = [...new Set(pocCatalog().find((p) => p.sku === plagg.sku)!.colors!.map((c) => c.hex.toUpperCase()))].filter((hex) => nwgFarg(plagg.nr, hex)?.bilder.fram).slice(0, 2);
  if (farger.length < 2) return t.skip("plagget har bara en färg");
  const v1 = await wordmark();
  const [forst, andra] = finns;
  const a = await iYtan(v1, forst, plagg.sku, "brost", { colors: { [plagg.sku]: farger[0] } });
  const b = await iYtan(v1, andra, plagg.sku, "vanster", { colors: { [plagg.sku]: farger[1] }, variants: { [andra]: [{ main: { from: "egen", text: "Laget" }, sub: { from: "mall" } }] } });
  if (!a || !b) return t.skip("ytorna går inte att trycka i de färgerna");
  await setClubProducts({ ids: [a.id], bolag: "craft" }, { priceSek: 349, customPrice: true });
  await setClubProducts({ ids: [b.id], bolag: "craft" }, { priceEur: 39.9 });
  const v2 = await nyVersion(v1.id, "craft", {});
  const r = (await ersattIShopparna(v1.id, v2!.id, "craft"))!;
  assert.deepEqual([r.publicerade, r.klubbar, r.borttagna], [2, 2, 2]);
  const nya = await listClubProducts({ bolag: "craft", designId: v2!.id });
  const na = nya.find((p) => p.clubId === forst)!;
  const nb = nya.find((p) => p.clubId === andra)!;
  assert.deepEqual([spec(na).print.zone, spec(na).product.garment.toUpperCase(), spec(na).color?.how], ["brost", farger[0], "vald"]);
  assert.deepEqual([spec(nb).print.zone, spec(nb).product.garment.toUpperCase(), spec(nb).color?.how], ["vanster", farger[1], "vald"]);
  assert.deepEqual([na.priceSek, na.customPrice, na.priceEur], [349, true, undefined]);
  assert.deepEqual([nb.priceEur, nb.customPrice, nb.variant], [39.9, undefined, b.variant]);
  assert.equal((spec(nb).design as { variant?: { main?: string } }).variant?.main, "Laget");
});

test("ett hävt stopp följer med till den nya versionen, och ett ohävt stoppar bara sin produkt", async (t) => {
  const finns = await klubbar();
  // Ytan "bara vänster bröst" i plaggets sista färg: beskedet läggs in innan något annat prov har frågat efter den.
  const plagg = plaggMed(["vanster"]);
  const farg = plagg && [...pocCatalog().find((p) => p.sku === plagg.sku)!.colors!].reverse().map((c) => nwgFarg(plagg.nr, c.hex)).find((f) => f?.bilder.fram);
  if (!plagg || !farg || finns.length < 2) return t.skip("New Waves sortiment eller två klubbar finns inte här");
  const zon = nwgZoner(plagg.nr).find((z) => nwgMotorId(z) === "vanster")!;
  await granskaZon(plagg.nr, farg.kod, zon);
  await query("INSERT INTO nwg_granskningar (nyckel, nr, fargkod, zon, godkand, hinder, utanfor, motivering, modell) VALUES ($1, $2, $3, $4, false, '[]', false, 'Provstopp', 'prov')", [granskningsnyckel(plagg.nr, farg.kod, zon), plagg.nr, farg.kod, zon.id]);
  const v1 = await wordmark();
  const val = { colors: { [plagg.sku]: farg.hex }, behall: { [plagg.sku]: { garment: farg.hex, zone: "vanster", klubbfarger: ["#111111", "#FFFFFF"] } } };
  const utkast = await clubProductDrafts(v1, finns.slice(0, 2), [plagg.sku], val);
  assert.deepEqual(utkast.map((u) => spec(u).review?.besked), ["stoppad", "stoppad"]);
  const { utkast: havda } = havStopp([utkast[0]], { motivering: "Ser bra ut", stopp: [{ sku: plagg.sku, farg: farg.hex, yta: zon.yta }] }, "Sara", "2026-12-22T10:00:00.000Z");
  await upsertClubProducts([havda[0], utkast[1]].map((u) => ({ ...u, status: "publicerad" as const })));
  const v2 = await nyVersion(v1.id, "craft", {});
  const r = (await ersattIShopparna(v1.id, v2!.id, "craft"))!;
  assert.deepEqual([r.publicerade, r.borttagna, r.stoppade.map((x) => x.clubId)], [1, 1, [finns[1]]]);
  const [ny] = await listClubProducts({ bolag: "craft", designId: v2!.id });
  assert.deepEqual(spec(ny).review?.havd, { av: "Sara", at: "2026-12-22T10:00:00.000Z", motivering: "Ser bra ut" });
  assert.equal((await listClubProducts({ bolag: "craft", designId: v1.id, clubId: finns[1] }))[0].status, "publicerad");
  // Hävningen gäller plagget, färgen och ytan, och aldrig New Waves egna regler.
  const gammal = spec(havda[0]);
  const s = spec(utkast[0]);
  assert.ok(spec(medHavning(utkast[0], gammal)).review?.havd);
  for (const annat of [{ ...s, print: { ...s.print, zone: "hoger" } }, { ...s, product: { ...s.product, garment: "#123456" } }, { ...s, review: { ...s.review!, regel: true } }]) assert.equal(spec(medHavning({ ...utkast[0], spec: annat }, gammal)).review?.havd, undefined);
});

test("bara de valda klubbarna får den nya versionen, och den gamla kan ligga kvar", async (t) => {
  const finns = await klubbar();
  const plagg = plaggMed(["brost"]);
  if (!plagg || finns.length < 2) return t.skip("New Waves sortiment eller två klubbar finns inte här");
  const v1 = await wordmark();
  for (const k of finns.slice(0, 2)) assert.ok(await iYtan(v1, k, plagg.sku, "brost"));
  assert.deepEqual((await versionensKlubbar(v1.id, "craft")).map((k) => [k.id, k.produkter]).sort(), finns.slice(0, 2).map((k) => [k, 1]).sort());
  assert.deepEqual(await versionensKlubbar(v1.id, "merch-mechanics"), []);
  const v2 = await nyVersion(v1.id, "craft", {});
  const r = (await ersattIShopparna(v1.id, v2!.id, "craft", { klubbar: [finns[0]] }))!;
  assert.deepEqual([r.publicerade, r.klubbar, r.borttagna], [1, 1, 1]);
  const lage = async (d: string) => Object.fromEntries((await listClubProducts({ bolag: "craft", designId: d })).map((p) => [p.clubId, p.status]));
  assert.deepEqual(await lage(v1.id), { [finns[0]]: "borttagen", [finns[1]]: "publicerad" });
  assert.deepEqual(await lage(v2!.id), { [finns[0]]: "publicerad" });
  // Resten av klubbarna senare, till samma version, med den gamla kvar.
  const resten = (await ersattIShopparna(v1.id, v2!.id, "craft", { behallGamla: true }))!;
  assert.deepEqual([resten.publicerade, resten.borttagna], [1, 0]);
  assert.deepEqual(await lage(v1.id), { [finns[0]]: "borttagen", [finns[1]]: "publicerad" });
  assert.deepEqual(await lage(v2!.id), { [finns[0]]: "publicerad", [finns[1]]: "publicerad" });
});

const formular = async (val: object, { ratt = true, farg = "#0033AA" } = {}) => {
  const f = new FormData();
  f.set("file", new File([new Uint8Array(await bild(farg))], "nytt.png", { type: "image/png" }));
  if (ratt) f.set("ratt", new Date().toISOString());
  f.set("val", JSON.stringify(val));
  return f;
};
const anropa = async (id: string, kaka: string, body: FormData | object) =>
  POST(new Request("http://localhost/x", { method: "POST", headers: { cookie: kaka, ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }) }, body: body instanceof FormData ? body : JSON.stringify(body) }), { params: Promise.resolve({ id }) });

test("en egen fil får en ny fil som ny version, med samma klubb, plagg, färg och yta", async (t) => {
  const finns = await klubbar();
  const plagg = plaggMed(["vanster"]);
  const v1 = await insertDesign({ name: "Drake", source: { type: "fil", artUrl: `data:image/png;base64,${(await bild("#111111")).toString("base64")}`, rights: "2026-12-01T10:00:00.000Z" }, companyId: "craft" });
  const kaka = await inloggadSom("granskare");
  // Rätten att använda filen krävs, som när designen skapas; och ett wordmark får inte en fil.
  assert.equal((await anropa(v1.id, kaka, await formular({}, { ratt: false }))).status, 400);
  assert.equal((await anropa((await wordmark()).id, kaka, await formular({}))).status, 400);
  assert.equal((await anropa(v1.id, kaka, { template: "kapsel" })).status, 400);
  if (!plagg || !finns.length) return t.skip("New Waves sortiment eller klubben finns inte här");
  const p = await iYtan(v1, finns[0], plagg.sku, "vanster");
  assert.ok(p);
  const res = await anropa(v1.id, kaka, await formular({ name: "Drake 2027", ersatt: true }));
  const svar = (await res.json()) as { design: { id: string; source: object; art: string }; ersatt: { publicerade: number; borttagna: number } };
  assert.equal(res.status, 200, JSON.stringify(svar));
  assert.deepEqual([svar.ersatt.publicerade, svar.ersatt.borttagna], [1, 1]);
  assert.deepEqual(svar.design.source, { type: "fil" }, "filen skickas inte tillbaka i svaret");
  const [ny] = await listClubProducts({ bolag: "craft", designId: svar.design.id });
  assert.deepEqual([ny.clubId, ny.sku, spec(ny).print.zone, spec(ny).product.garment], [p.clubId, p.sku, "vanster", spec(p).product.garment]);
  const [rad] = await query<{ version: number; source: { artUrl: string; rights?: string } }>("SELECT version, source FROM designs WHERE id = $1", [svar.design.id]);
  assert.equal(rad.version, 2);
  assert.ok(rad.source.rights);
  assert.notEqual(rad.source.artUrl, (v1.source as { artUrl: string }).artUrl);
});

test("tillvalet namn och nummer följer med till den nya versionen, och kan ändras där utan att den gamla ändras", async () => {
  const d = await wordmark();
  const val = { namn: { yta: "rygg-hel" as const, typsnitt: "anton", farg: "auto" as const, hojdCm: 5 } };
  await sparaNamnval({ designId: d.id, sku: "3410010", val, bolag: "craft", vem: "u-1" });
  await sparaNamnval({ designId: d.id, sku: "3410010", clubId: A, val: null, bolag: "craft", vem: "u-1" });
  const ny = (await nyVersion(d.id, "craft", { name: "Retro 2" }))!;
  assert.deepEqual(await designensNamnval(ny.id), [{ sku: "3410010", clubId: null, val }, { sku: "3410010", clubId: A, val: null }]);
  await sparaNamnval({ designId: ny.id, sku: "3410010", val: null, bolag: "craft", vem: "u-1" });
  assert.equal((await designensNamnval(d.id)).length, 2);
});

test("tillbaka till en version som redan finns: priserna och tillvalet är de som shoppen hade, inte de gamla", async (t) => {
  const finns = await klubbar();
  const plagg = plaggMed(["brost", "vanster"]);
  if (!plagg || finns.length < 2) return t.skip("New Waves sortiment eller två klubbar finns inte här");
  const v1 = await wordmark();
  const [a, b] = finns;
  for (const k of [a, b]) {
    const p = await iYtan(v1, k, plagg.sku, "brost");
    assert.ok(p);
    await setClubProducts({ ids: [p.id], bolag: "craft" }, { priceSek: 111, customPrice: true, priceEur: 11 });
  }
  const v2 = (await nyVersion(v1.id, "craft", {}))!;
  assert.equal((await ersattIShopparna(v1.id, v2.id, "craft"))!.publicerade, 2);
  const i = async (d: string, k: string) => (await listClubProducts({ bolag: "craft", designId: d, clubId: k }))[0];
  // I den andra versionen: den ena klubben får tillbaka standardpriset, den andra ett nytt, och namn på plagget.
  const standard = (await clubProductDrafts(v2, [a], [plagg.sku]))[0].priceSek;
  await setClubProducts({ ids: [(await i(v2.id, a)).id], bolag: "craft" }, { priceSek: standard, customPrice: false, priceEur: null });
  await setClubProducts({ ids: [(await i(v2.id, b)).id], bolag: "craft" }, { priceSek: 222, customPrice: true });
  const val = { namn: { yta: "rygg-hel" as const, typsnitt: "anton", farg: "auto" as const, hojdCm: 5 } };
  await sparaNamnval({ designId: v2.id, sku: plagg.sku, val, bolag: "craft", vem: "u-1" });
  await sparaNamnval({ designId: v2.id, sku: plagg.sku, clubId: b, val: null, bolag: "craft", vem: "u-1" });
  const r = (await ersattIShopparna(v2.id, v1.id, "craft"))!;
  assert.deepEqual([r.publicerade, r.borttagna], [2, 2]);
  const [na, nb] = [await i(v1.id, a), await i(v1.id, b)];
  assert.deepEqual([na.priceSek, na.customPrice, na.priceEur, na.status], [standard, undefined, undefined, "publicerad"]);
  assert.deepEqual([nb.priceSek, nb.customPrice, nb.priceEur], [222, true, 11]);
  const tillval = await produkternasNamnval([na, nb]);
  assert.deepEqual([tillval.get(na.id), tillval.get(nb.id)], [val, undefined]);
});

test("en produkt som redan ligger i shoppen i den nya versionen rörs inte när den gamla tas bort", async (t) => {
  const finns = await klubbar();
  const plagg = plaggMed(["brost"]);
  if (!plagg || !finns.length) return t.skip("New Waves sortiment eller klubben finns inte här");
  const v1 = await wordmark();
  assert.ok(await iYtan(v1, finns[0], plagg.sku, "brost"));
  const v2 = (await nyVersion(v1.id, "craft", {}))!;
  await ersattIShopparna(v1.id, v2.id, "craft", { behallGamla: true });
  const [ny] = await listClubProducts({ bolag: "craft", designId: v2.id });
  await setClubProducts({ ids: [ny.id], bolag: "craft" }, { priceSek: 333, customPrice: true });
  // Behåll båda en gång till ändrar inget; sedan tas den gamla bort.
  assert.equal((await ersattIShopparna(v1.id, v2.id, "craft", { behallGamla: true }))!.publicerade, 0);
  const r = (await ersattIShopparna(v1.id, v2.id, "craft"))!;
  assert.deepEqual([r.publicerade, r.klubbar, r.borttagna], [1, 1, 1]);
  const [nu] = await listClubProducts({ bolag: "craft", designId: v2.id });
  assert.deepEqual([nu.id, nu.priceSek, nu.status], [ny.id, 333, "publicerad"]);
  assert.equal((await listClubProducts({ bolag: "craft", designId: v1.id }))[0].status, "borttagen");
});

test("klubbens material görs om till den nya versionen, bara där det fanns något, och det gamla ligger kvar", async (t) => {
  const finns = await klubbar();
  const plagg = plaggMed(["brost"]);
  if (!plagg || finns.length < 2) return t.skip("New Waves sortiment eller två klubbar finns inte här");
  const v1 = await wordmark();
  for (const k of finns.slice(0, 2)) assert.ok(await iYtan(v1, k, plagg.sku, "brost"));
  await listDrafts({ bolag: "craft" });
  await query("DELETE FROM poc_content_drafts");
  const season = { id: "sommar", label: "Sommar", nature: "sommar" as const, hook: "h", line: "l" };
  assert.equal((await createDrafts(v1.id, [finns[0]], { origin: "https://exempel.se", season })).drafts, 1);
  const res = await anropa(v1.id, await inloggadSom("granskare"), { name: "Retro 2", ersatt: true });
  const svar = (await res.json()) as { design: { id: string }; ersatt: { publicerade: number; material?: number } };
  assert.deepEqual([res.status, svar.ersatt.publicerade, svar.ersatt.material], [200, 2, 1]);
  const [gammalt, ...inga] = await listDrafts({ bolag: "craft", designId: v1.id });
  const [nytt, ...fler] = await listDrafts({ bolag: "craft", designId: svar.design.id });
  assert.deepEqual([inga.length, fler.length, nytt.clubId, nytt.season?.id, nytt.status], [0, 0, finns[0], "sommar", "utkast"]);
  const [p] = await listClubProducts({ bolag: "craft", designId: svar.design.id, clubId: finns[0] });
  assert.deepEqual(nytt.products.map((x) => x.id), [p.id]);
  assert.ok(gammalt && gammalt.products[0].id !== p.id);
  await query("DELETE FROM poc_content_drafts");
});

test("versionen: fel bolag och fel roll nekas, och det går bara att byta inom kedjan", async () => {
  const v1 = await wordmark();
  const annan = await wordmark();
  assert.equal((await anropa(v1.id, "", {})).status, 401);
  assert.equal((await anropa(v1.id, await inloggadSom("granskare", "merch-mechanics"), { name: "Stulen" })).status, 404);
  assert.equal((await anropa(v1.id, await inloggadSom("designer"), { ersatt: true })).status, 403);
  assert.equal((await anropa(v1.id, await inloggadSom("saljare"), { name: "Nej" })).status, 401);
  await query("TRUNCATE users CASCADE");
  const kaka = await inloggadSom("granskare");
  assert.equal((await anropa(v1.id, kaka, { till: annan.id, ersatt: true })).status, 404);
  assert.equal((await anropa(v1.id, kaka, { till: v1.id, ersatt: true })).status, 404);
  assert.equal((await query("SELECT 1 FROM designs")).length, 2, "inget nytt skapades");
});
