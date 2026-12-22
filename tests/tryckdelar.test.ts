import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { DELETE, PUT } from "@/app/api/v1/craft/designs/[id]/delar/route";
import { POST } from "@/app/api/v1/craft/delar/route";
import { designensDelar, gallande, sparaDelar } from "@/lib/delar/lagring";
import { type Delar, delarParam, delnycklar, lasDelarParam, medDelar, rensaDelar } from "@/lib/delar/regler";
import { delarnasLage, type Delvy } from "@/lib/delar/tryck";
import { renderWordmark } from "@/lib/newwave/wordmark/render";
import { findTemplate, allTemplates } from "@/lib/newwave/wordmark/store";
import { nwgBaser, nwgNr } from "@/lib/nwg/bas";
import { nwgUnderlag } from "@/lib/nwg/filer";
import { clubProductDrafts, type GarmentSpec, garmentArt, godkandaUtkast, jobFiles, pocClub, readSpec } from "@/lib/poc/build";
import { baseProduct, pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { havStopp } from "@/lib/poc/havStopp";
import { insertDesign, listClubProducts, upsertClubProducts } from "@/lib/poc/store";
import { nyVersion } from "@/lib/poc/versioner";
import { inloggadSom as kaka } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Tryckets delar (krav U2 3.3): storlek, plats, färg, text och dolda rader, i mockupen, tryckfilen och versionen. */

process.env.NWG_GRANSKA = "0";
createRequire(import.meta.url)("playwright-core");
const [A, B] = ["aik-friidrott", "hammarby-if-ff"];
const WM = "kapsel";

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, design_events CASCADE");
});
after(stang);

const spec = (p: { spec: Record<string, unknown> }) => readSpec(p.spec) as GarmentSpec;
const tshirt = () => pocCatalog().find((p) => p.sku === "3410010" && baseProduct(p) && nwgBaser().some(({ bas }) => bas.id === baseProduct(p)!.id));
/** Den lägsta raden: den som först blir för liten. */
const minst = (l: Delvy[]) => l.filter((x) => x.hojdCm).sort((a, b) => a.hojdCm! - b.hojdCm!)[0];
const inloggadSom = async (...a: Parameters<typeof kaka>) => ({ cookie: await kaka(...a) });
const design = (template = WM) => insertDesign({ name: "Delprov", source: { type: "ordmall", template }, companyId: "craft" });

test("i adressen: samma ändringar tillbaka, det som är som i mallen tas bort, och skräp nekas", () => {
  const d: Delar = { stor: { name2: { skala: 1.2, x: 40, y: -20, farg: "secondary", text: "ÅÄÖ_~* 1926" }, marke: { dold: true }, name1: { skala: 1, x: 0 } }, liten: { monogram: { farg: "ink" } } };
  const rensad = rensaDelar(d)!;
  assert.deepEqual(Object.keys(rensad.stor!), ["marke", "name2"]);
  assert.deepEqual(lasDelarParam(delarParam(d)), rensad);
  assert.deepEqual(lasDelarParam(new URL(`http://x/?dl=${encodeURIComponent(delarParam(d))}`).searchParams.get("dl")), rensad);
  assert.equal(delarParam({ stor: { name1: { skala: 1 } } }), "");
  for (const fel of ["name2_s900", "name2_cgold", "NAME_s50", "name2_x9999", ""]) assert.equal(lasDelarParam(fel), undefined, fel);
});

test("mallen utan ändringar är samma objekt, och varje inbyggt wordmark ritas exakt som förut", async () => {
  const klubb = { id: A, name: "AIK Friidrott", colors: ["#111111", "#FFD400"], founded: 1891, sports: ["Friidrott"] };
  for (const t of (await allTemplates()).slice(0, 12)) {
    assert.equal(medDelar(t, undefined), t);
    assert.equal(medDelar(t, {}), t);
    const k = delnycklar(t.layers);
    assert.equal(new Set(k).size, k.length, t.id);
    const [a, b] = await Promise.all([renderWordmark(t, klubb, { icon: true, ornament: true, variant: "light" }), renderWordmark(medDelar(t, { finnsinte: { skala: 2 } }), klubb, { icon: true, ornament: true, variant: "light" })]);
    assert.equal(a.svg, b.svg);
  }
});

test("en rad: större, flyttad, i en annan färg, med egen text och dold", async () => {
  const t = (await findTemplate(WM))!;
  const klubb = { id: A, name: "AIK Friidrott", colors: ["#0B5FFF", "#C8102E"], founded: 1891, sports: ["Friidrott"] };
  const rita = (u: NonNullable<Delar["stor"]>) => renderWordmark(medDelar(t, u), klubb, { icon: false, ornament: true, variant: "light", canvas: true });
  const nycklar = delnycklar(t.layers);
  const i = t.layers.findIndex((l) => l.kind === "text");
  const rad = nycklar[i];
  const plats = async (u: NonNullable<Delar["stor"]>) => (await rita(u)).lager.find((l) => l.index === i)!;
  const grund = await plats({});
  const stor = await plats({ [rad]: { skala: 1.5 } });
  assert.ok(Math.abs(stor.versal! / grund.versal! - 1.5) < 0.02, `${grund.versal} → ${stor.versal}`);
  const flyttad = await plats({ [rad]: { x: 60, y: -30 } });
  assert.ok(Math.abs(flyttad.x - grund.x - 60) < 0.1 && Math.abs(flyttad.y - grund.y + 30) < 0.1);
  assert.ok(!(await rita({ [rad]: { dold: true } })).lager.some((l) => l.text === grund.text));
});

test("förhandsvisningen: delarna med namn, färger och mått, och det som inte går att trycka säger till", async (t) => {
  const p = tshirt();
  if (!p || !(await pocClub(A))) return t.skip("New Waves sortiment eller klubben finns inte här");
  const d = await design();
  const lage = async (delar?: Delar, zones?: { [sku: string]: "vanster" }) => {
    const [u] = await clubProductDrafts(d, [A], [p.sku], { delar: delar ?? null, zones });
    return (await delarnasLage(spec(u)))!;
  };
  const grund = await lage();
  assert.equal(grund.problem.length, 0);
  assert.ok(grund.breddCm > 10 && grund.delar.some((x) => x.slag === "marke") && grund.delar.filter((x) => x.slag === "text").length >= 2);
  const rad = minst(grund.delar);
  // På bröstmärket är raden en dryg centimeter hög: en tredjedel av den går inte att trycka.
  const liten = await lage({ stor: { [rad.nyckel]: { skala: 0.3 } } }, { [p.sku]: "vanster" });
  assert.match(liten.problem[0]?.fel ?? "", / mm hög\. Texten ska vara minst /);
  const dold = await lage({ stor: { [rad.nyckel]: { dold: true } } });
  // En del som krymper blir mindre på plagget, och de andra raderna står kvar i sin storlek – också när den är bredast.
  const hojd = (l: typeof grund, k: string) => l.delar.find((x) => x.nyckel === k)!.hojdCm!;
  for (const x of grund.delar.filter((y) => y.slag === "text")) {
    const krympt = await lage({ stor: { [x.nyckel]: { skala: 0.8 } } });
    assert.ok(Math.abs(hojd(krympt, x.nyckel) / hojd(grund, x.nyckel) - 0.8) < 0.08, `${x.nyckel}: ${hojd(grund, x.nyckel)} → ${hojd(krympt, x.nyckel)}`);
    for (const y of grund.delar) if (y.slag === "text" && y !== x) assert.equal(hojd(krympt, y.nyckel), hojd(grund, y.nyckel));
    assert.ok(krympt.breddCm <= grund.breddCm);
  }
  assert.equal(dold.delar.find((x) => x.nyckel === rad.nyckel)!.ruta, undefined);
  // Den lilla raden står i en ram utan fyllning: i plaggets färg syns den inte. Raden med kontur syns ändå.
  const smal = grund.delar.find((x) => x.nyckel === "name1")!;
  assert.ok(!smal.farger!.some((f) => f.id === "paper"));
  assert.match((await lage({ stor: { name1: { farg: "paper" } } })).problem.map((x) => x.fel).join(" "), /syns för dåligt/);
  const inget = await lage({ stor: Object.fromEntries(grund.delar.map((x) => [x.nyckel, { dold: true }])) });
  assert.match(inget.problem.at(-1)!.fel, /Visa minst en rad/);
  assert.match((await lage({ stor: { [rad.nyckel]: { text: "ΩΩ" } } })).problem.map((x) => x.fel).join(" "), /saknar Ω/);
});

test("ändringen följer med i produkten: specifikationen, mockupens adress och tryckfilen, och bara där den gäller", async (t) => {
  const p = tshirt();
  if (!p || !(await pocClub(A)) || !(await pocClub(B))) return t.skip("New Waves sortiment eller klubbarna finns inte här");
  const d = await design();
  const utan = await clubProductDrafts(d, [A, B], [p.sku]);
  assert.ok(utan.every((u) => !("delar" in spec(u).design) && !u.mockupUrl.includes("dl=")));
  const alla: Delar = { stor: { marke: { skala: 1.4 } } };
  const egna: Delar = { stor: { marke: { dold: true } } };
  await sparaDelar({ designId: d.id, delar: alla, bolag: "craft", vem: "u-1" });
  await sparaDelar({ designId: d.id, clubId: B, delar: egna, bolag: "craft", vem: "u-1" });
  const med = await clubProductDrafts(d, [A, B], [p.sku]);
  const [a, b] = [A, B].map((k) => med.find((u) => u.clubId === k)!);
  assert.deepEqual([spec(a).design.delar, spec(b).design.delar], [alla, egna]);
  assert.deepEqual(lasDelarParam(new URL(a.mockupUrl, "http://x").searchParams.get("dl")), alla);
  // Tryckfilen är inte densamma som förut, och samma ändring ger samma fil.
  const [forut, nu, igen] = await Promise.all([garmentArt(spec(utan.find((u) => u.clubId === A)!), 600), garmentArt(spec(a), 600), garmentArt(spec(a), 600)]);
  assert.ok(forut && nu && igen);
  assert.notEqual(forut.svg, nu.svg);
  assert.equal(nu.svg, igen.svg);
  await upsertClubProducts([{ ...a, status: "publicerad" }]);
  const [prod] = await listClubProducts({ designId: d.id, bolag: "craft" });
  const rad = { id: "ln-1", clubProductId: prod.id, sku: prod.sku, kind: "plagg" as const, title: prod.title, size: "M", qty: 1, unitSek: 1 };
  const filerna = async (produkt: typeof prod) => (await jobFiles({ id: `job-delar-${Date.now()}`, orderNumber: "IS-1", producer: "tryckeri", lineIds: ["ln-1"], createdAt: new Date().toISOString() }, [rad], [produkt])).filter((f) => /\.(svg|png)$/.test(f.name));
  const [medDel, utanDel] = [await filerna(prod), await filerna({ ...prod, spec: spec(utan.find((u) => u.clubId === A)!) as unknown as typeof prod.spec })];
  assert.ok(medDel.length && medDel.length === utanDel.length);
  for (const [i, f] of medDel.entries()) assert.notEqual(Buffer.from(f.data as Uint8Array).toString("base64"), Buffer.from(utanDel[i].data as Uint8Array).toString("base64"), f.name);
  // En ny version med samma wordmark har samma ändringar; med ett annat wordmark börjar den från mallen.
  const ny = (await nyVersion(d.id, "craft", {}))!;
  assert.equal((await gallande(ny.id)).length, 2);
  const annan = (await nyVersion(d.id, "craft", { source: { type: "ordmall", template: "retro" } }))!;
  assert.equal((await gallande(annan.id)).length, 0);
});

test("en ändring som inte går att trycka på en mindre yta stoppas där, och bara där, innan något skapas", async (t) => {
  const p = tshirt();
  if (!p || !(await pocClub(A)) || !(await pocClub(B))) return t.skip("New Waves sortiment eller klubbarna finns inte här");
  const d = await design();
  const pa = (yta: "rygg" | "vanster", opts: Parameters<typeof clubProductDrafts>[3] = {}) => clubProductDrafts(d, [A, B], [p.sku], { zones: { [p.sku]: yta }, ...opts });
  const rader = (await delarnasLage(spec((await pa("vanster", { delar: null }))[0])))!.delar;
  const rad = minst(rader);
  // Så liten att raden går att trycka på ryggen men inte på bröstet.
  const paRygg = minst((await delarnasLage(spec((await pa("rygg", { delar: null }))[0])))!.delar);
  const skala = Math.ceil((0.85 / paRygg.hojdCm!) * 100) / 100;
  assert.ok(rad.hojdCm! * skala < 0.78, `${rad.hojdCm} på bröstet, ${paRygg.hojdCm} på ryggen`);
  const delar: Delar = { stor: { [rad.nyckel]: { skala } } };
  await sparaDelar({ designId: d.id, delar, bolag: "craft", vem: "u-1" });
  assert.equal(godkandaUtkast(await pa("rygg")).stoppade.length, 0);
  const brost = await pa("vanster");
  const { ok, stoppade } = godkandaUtkast(brost);
  assert.deepEqual([ok.length, stoppade.length], [0, 2]);
  assert.match(stoppade[0].skal ?? "", / mm hög\. Texten ska vara minst 8 mm\./);
  assert.ok(brost.every((u) => spec(u).review?.regel && spec(u).review?.tryckdel));
  // Stoppet är ingen bedömning av en bild: det går inte att häva, det rättas i trycket.
  const hav = { motivering: "Det ser bra ut", stopp: brost.map((u) => ({ sku: u.sku, farg: spec(u).product.garment, yta: spec(u).review!.yta })) };
  assert.equal(godkandaUtkast(havStopp(brost, hav, "Elin", new Date().toISOString()).utkast).stoppade.length, 2);
  // Redigeringen visar trycket ändå, och när det är rättat för en klubb skapas den klubbens plagg.
  assert.ok((await pa("vanster", { delar })).every((u) => !spec(u).review?.tryckdel));
  await sparaDelar({ designId: d.id, clubId: B, delar: { stor: { marke: { skala: 0.9 } } }, bolag: "craft", vem: "u-1" });
  assert.deepEqual(godkandaUtkast(await pa("vanster")).ok.map((u) => u.clubId), [B]);
});

test("klubbens varianter behåller sina texter när raden har en egen text", async (t) => {
  const p = tshirt();
  if (!p || !(await pocClub(A))) return t.skip("New Waves sortiment eller klubben finns inte här");
  const d = await design();
  const variants = { [A]: [{ main: { from: "mall" as const }, sub: { from: "mall" as const } }, { main: { from: "egen" as const, text: "Gnaget" }, sub: { from: "mall" as const } }] };
  const lagen = async () => Promise.all((await clubProductDrafts(d, [A], [p.sku], { variants })).map(async (u) => ({ variant: u.variant, l: (await delarnasLage(spec(u)))! })));
  const [mall, gnaget] = await lagen();
  assert.ok(!mall.variant && gnaget.variant);
  const rad = gnaget.l.delar.find((x) => x.namn.toUpperCase() === "GNAGET")!;
  // Raden som varianten har en text för skrivs inte om här, de andra gör det.
  assert.equal(rad.text, undefined);
  assert.equal(mall.l.delar.find((x) => x.nyckel === rad.nyckel)!.text, "");
  await sparaDelar({ designId: d.id, clubId: A, delar: { stor: { [rad.nyckel]: { text: "Friidrott" } } }, bolag: "craft", vem: "u-1" });
  const [mall2, gnaget2] = await lagen();
  assert.equal(mall2.l.delar.find((x) => x.nyckel === rad.nyckel)!.namn.toUpperCase(), "FRIIDROTT");
  assert.equal(gnaget2.l.delar.find((x) => x.nyckel === rad.nyckel)!.namn.toUpperCase(), "GNAGET");
});

test("New Waves underlag: måttet är det som syns, och ett krympt namn trycks krympt", async (t) => {
  const p = tshirt();
  if (!p || !(await pocClub(A))) return t.skip("New Waves sortiment eller klubben finns inte här");
  const d = await design();
  const grund = spec((await clubProductDrafts(d, [A], [p.sku], { delar: null }))[0]);
  const texter = (await delarnasLage(grund))!.delar.filter((x) => x.slag === "text");
  const delar: Delar = { stor: { ...Object.fromEntries(texter.map((x) => [x.nyckel, { skala: 0.8 }])), form: { skala: 0.8 }, marke: { skala: 0.8 } } };
  const andrad = spec((await clubProductDrafts(d, [A], [p.sku], { delar }))[0]);
  const [forut, nu, visat] = [await nwgUnderlag(grund), await nwgUnderlag(andrad), (await delarnasLage(andrad))!];
  assert.ok(Math.abs(nu.breddCm / forut.breddCm - 0.8) < 0.05, `${forut.breddCm} → ${nu.breddCm}`);
  assert.ok(Math.abs(nu.breddCm - visat.breddCm) <= 0.3 && Math.abs(nu.hojdCm - visat.hojdCm) <= 0.3, `${nu.breddCm} × ${nu.hojdCm}, i rutan ${visat.breddCm} × ${visat.hojdCm}`);
  assert.deepEqual(nu.kontroll.problem.filter((x) => !forut.kontroll.problem.includes(x)), []);
});

test("ångra: den senaste sparningen tas tillbaka, för alla eller för en klubb, och klubben kan följa alla igen", async () => {
  const d = await design();
  const v = { designId: d.id, bolag: "craft", vem: "u-1" };
  const s = (skala: number): Delar => ({ stor: { marke: { skala } } });
  await sparaDelar({ ...v, delar: s(1.2) });
  await sparaDelar({ ...v, delar: s(1.4) });
  await sparaDelar({ ...v, clubId: A, delar: s(0.8) });
  assert.deepEqual([(await designensDelar(d.id))(A), (await designensDelar(d.id))(B)], [s(0.8), s(1.4)]);
  await sparaDelar({ ...v, clubId: A, delar: null });
  assert.deepEqual((await designensDelar(d.id))(A), s(1.4));
  const vem = await inloggadSom("designer", "craft");
  const angra = (klubb?: string) => DELETE(new Request(`http://localhost/api/v1/craft/designs/${d.id}/delar${klubb ? `?klubb=${klubb}` : ""}`, { method: "DELETE", headers: vem }), { params: Promise.resolve({ id: d.id }) });
  assert.equal((await angra(A)).status, 200);
  assert.deepEqual((await designensDelar(d.id))(A), s(0.8));
  assert.equal((await angra()).status, 200);
  assert.deepEqual((await designensDelar(d.id))(B), s(1.2));
  assert.equal((await angra()).status, 200);
  assert.equal((await designensDelar(d.id))(B), null);
  assert.equal((await angra()).status, 409);
});

test("en uppladdad fil: märket går att flytta, göra större eller dölja, och motivet byter färg", async (t) => {
  const p = tshirt();
  if (!p || !(await pocClub(A))) return t.skip("New Waves sortiment eller klubben finns inte här");
  const png = await sharp({ create: { width: 400, height: 200, channels: 4, background: "#000000" } }).png().toBuffer();
  const d = await insertDesign({ name: "Fil", source: { type: "fil", artUrl: `data:image/png;base64,${png.toString("base64")}` }, companyId: "craft" });
  const lage = async (delar: Delar | null) => {
    const [u] = await clubProductDrafts(d, [A], [p.sku], { delar });
    return { u, l: (await delarnasLage(spec(u)))! };
  };
  const [grund, stor, dold] = [await lage(null), await lage({ stor: { marke: { skala: 1.5 } } }), await lage({ stor: { marke: { dold: true } } })];
  assert.ok(!grund.u.mockupUrl.includes("dl=") && stor.u.mockupUrl.includes("dl="));
  assert.ok(stor.l.kvot < grund.l.kvot && dold.l.kvot > grund.l.kvot);
  assert.equal(dold.l.delar.find((x) => x.nyckel === "marke")!.ruta, undefined);
  assert.ok((await garmentArt(spec(stor.u)))!.png.length > 1000);
});

test("vägarna: rätt bolag och roll, och en ändring som inte går att trycka sparas inte", async (t) => {
  const p = tshirt();
  if (!p || !(await pocClub(A)) || !(await pocClub(B))) return t.skip("New Waves sortiment eller klubbarna finns inte här");
  const d = await design();
  const plagget = { klubb: A, sku: p.sku, zones: { [p.sku]: "vanster" } };
  const skicka = (h: HeadersInit, body: unknown) => PUT(new Request(`http://localhost/x`, { method: "PUT", headers: { "Content-Type": "application/json", ...h }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: d.id }) });
  const visa = (h: HeadersInit, body: unknown) => POST(new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json", ...h }, body: JSON.stringify(body) }));
  const ny = { delar: { stor: { marke: { skala: 1.3 } } }, plagget, klubbar: [A, B] };
  assert.equal((await skicka({}, ny)).status, 401);
  assert.equal((await skicka(await inloggadSom("saljare", "craft"), ny)).status, 403);
  assert.ok([403, 404].includes((await skicka(await inloggadSom("designer", "merch-mechanics"), ny)).status));
  assert.equal((await visa({}, { designId: d.id, ...plagget })).status, 401);
  assert.ok([403, 404].includes((await visa(await inloggadSom("designer", "merch-mechanics"), { designId: d.id, ...plagget })).status));
  assert.equal((await gallande(d.id)).length, 0);
  const designer = await inloggadSom("designer", "craft");
  // Klubbens namn skrivs inte om för alla klubbar på en gång.
  assert.equal((await skicka(designer, { ...ny, delar: { stor: { name2: { text: "SAMMA" } } } })).status, 400);
  const lage = (await (await visa(designer, { designId: d.id, ...plagget })).json()) as { delar: Delvy[]; angra: { alla: number } };
  assert.equal(lage.angra.alla, 0);
  const rad = minst(lage.delar).nyckel;
  const fel = await skicka(designer, { ...ny, delar: { stor: { [rad]: { skala: 0.3 } } } });
  assert.equal(fel.status, 422);
  assert.equal((await gallande(d.id)).length, 0);
  const ok = await skicka(designer, ny);
  assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()));
  assert.deepEqual(await gallande(d.id), [{ clubId: null, delar: ny.delar }]);
  const [h] = await query<{ handelse: string }>("SELECT handelse FROM design_events WHERE design_id = $1 ORDER BY id DESC LIMIT 1", [d.id]);
  assert.equal(h.handelse, "tryckdelar");
  assert.equal((await visa(designer, { template: WM, ...plagget, delar: ny.delar })).status, 200);
});
