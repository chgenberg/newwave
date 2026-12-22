import "./hjalp";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import { GET as forhandsbild } from "@/app/api/v1/halsduk/personlig/route";
import { GET as status, POST as lagg } from "@/app/api/v1/orders/route";
import { GET as allaFiler } from "@/app/api/v1/producers/[producer]/jobs/[id]/files/route";
import { GET as enFil } from "@/app/api/v1/producers/[producer]/jobs/[id]/files/[name]/route";
import { GET as ettJobb } from "@/app/api/v1/producers/[producer]/jobs/[id]/route";
import { GET as kon } from "@/app/api/v1/producers/[producer]/jobs/route";
import { POST as rapportera } from "@/app/api/v1/producers/[producer]/jobs/[id]/status/route";
import { queueView } from "@/components/poc/producer/data";
import { namnzip } from "@/lib/b2b/namn";
import { orderExcel } from "@/lib/b2b/excel";
import { tillFlodet } from "@/lib/b2b/flode";
import { bekrafta, hamtaOrder, sortiment, sparaUtkast } from "@/lib/b2b/order";
import { sattHalsduken } from "@/lib/halsduk/lage";
import { sattVal, sparaNiva } from "@/lib/halsduk/paket";
import { ORD_FEL, sparaOrd, sparratOrd } from "@/lib/halsduk/ord";
import { rensaText } from "@/lib/halsduk/text";
import { skapaKanal } from "@/lib/koppling/kanaler";
import { kanalensFlode } from "@/lib/koppling/flode";
import { lasTexter, personligText } from "@/lib/namn/regler";
import { clubProductDrafts, personligSpec, pocClub, readSpec, scarfPackage, type ScarfSpec } from "@/lib/poc/build";
import { SCARF_SKU, sellable } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { createOrder, PocError } from "@/lib/poc/orders";
import { kontrolleraPersonlig, rensaPersonlig } from "@/lib/poc/personlig";
import { purgeCustomer } from "@/lib/poc/privacy";
import { insertDesign, listJobs, upsertClubProducts } from "@/lib/poc/store";
import type { NewOrder } from "@/lib/poc/types";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/**
 * Kundens egen text på halsduken (krav U2 12.1), de spärrade orden, och kedjan från en kanals order till stickeriets
 * filer och tillbaka (12.2–12.5): ett eget stickunderlag för varje personlig rad.
 */

createRequire(import.meta.url)("playwright-core");
process.env.INTERSPORT_API_KEY = "butikens-nyckel-i-testet";
process.env.PRODUCER_KEY_STICKERI = "stickeriets-nyckel-i-testet";
const KLUBB = "aik-friidrott";
const KUND = { name: "Kim", email: "kim@exempel.se" };
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

before(async () => {
  await testdatabas();
  if (await pocClub(KLUBB)) await clubProductDrafts({ id: "varm", name: "Varm", source: { type: "ordmall", template: "kapsel" }, createdAt: "" }, [KLUBB], [SCARF_SKU]);
});
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, orders, order_lines, production_jobs, order_events, hub_outbox, kanaler, sparrade_ord, halsduk_val, halsduk_nivaer, b2b_orders, b2b_order_lines CASCADE");
  await tomKonton();
});
after(async () => {
  await new Promise((r) => setTimeout(r, 1500));
  await stang();
});

const finns = async () => sellable(SCARF_SKU) && Boolean(await pocClub(KLUBB));
async function halsduk(companyId = "craft") {
  const d = await insertDesign({ name: "Klassisk", source: { type: "ordmall", template: "kapsel" }, companyId });
  const [p] = await upsertClubProducts((await clubProductDrafts(d, [KLUBB], [SCARF_SKU])).map((u) => ({ ...u, status: "publicerad" as const })));
  return p;
}
const order = (cp: string, personlig: { namn?: string; nummer?: string; text?: string } | undefined, ref?: string): NewOrder => ({ clubId: KLUBB, customer: KUND, ...(ref ? { externalRef: ref } : {}), lines: [{ clubProductId: cp, qty: 1, ...(personlig ? { personlig } : {}) }] });
const visa = (q: Record<string, string>, h: Record<string, string> = {}) => forhandsbild(new Request(`http://localhost/api/v1/halsduk/personlig?${new URLSearchParams(q)}`, { headers: h }));

test("texten: versaler, en eller två rader, och antingen ett namn eller en text", () => {
  assert.deepEqual(rensaText("  grattis \r\n\r\n farmor!  "), { text: "GRATTIS\nFARMOR!" });
  assert.deepEqual(rensaText("est. 1891"), { text: "EST. 1891" });
  assert.deepEqual(rensaText("a\nb\nc"), { fel: "Högst två rader." });
  assert.ok("fel" in rensaText("  \n "));
  assert.ok("fel" in rensaText("a\u0007b"));
  assert.deepEqual(rensaPersonlig({ text: "2024" }), { namn: "", text: "2024" });
  assert.match((rensaPersonlig({ namn: "ELLA", text: "HEJ" }) as { fel: string }).fel, /inte båda/);
  // Utan text är svaret exakt som förut, så att äldre ordrars underlag och jämförelser inte ändras.
  assert.equal(JSON.stringify(rensaPersonlig({ namn: "ella", nummer: "7", text: "" })), '{"namn":"ELLA","nummer":"7"}');
  assert.equal(personligText({ namn: "", text: "GRATTIS\nFARMOR" }), "GRATTIS / FARMOR");
  assert.equal(personligText({ namn: "ELLA", nummer: "7" }), "ELLA 7");
  assert.deepEqual(lasTexter("Grattis\tFarmor\n2024\n"), [{ text: "Grattis\nFarmor", qty: 1 }, { text: "2024", qty: 1 }]);
  assert.deepEqual(lasTexter("Rad 1;Rad 2;Antal\nHeja;Laget;3\n;;2"), [{ text: "Heja\nLaget", qty: 3 }]);
});

test("gränsen kommer ur stickeriets kontroll, och kunden får skälet och sin förhandsbild", async (t) => {
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  const p = await halsduk();
  for (const text of ["EST. 1891", "GRATTIS\nFARMOR", "2024"]) assert.deepEqual(await kontrolleraPersonlig(p, { namn: "", text }), { ok: true }, text);
  // Lång text ryms bara med bokstäver som är för små: måtten i svaret är kontrollens egna.
  const lang = await kontrolleraPersonlig(p, { namn: "", text: "VI SOM ALDRIG GER UPP OCH ALLTID STÅR HÄR I REGN OCH SNÖ OCH I ALLA VÄDER" });
  assert.equal(lang.ok, false);
  const [, hojd, minst] = /blir (\d+) mm höga, och minst (\d+) mm/.exec((lang as { fel: string }).fel) ?? [];
  assert.ok(Number(hojd) < Number(minst), (lang as { fel: string }).fel);
  // Strax under gränsen avrundas höjden till gränsens eget tal: beskedet får inte säga emot sig självt.
  const beskeden: string[] = [];
  for (let n = 54; n <= 58; n += 1) {
    const k = await kontrolleraPersonlig(p, { namn: "", text: "VI STÅR HÄR ".repeat(8).slice(0, n).trim() });
    if (!k.ok) beskeden.push(k.fel);
  }
  assert.ok(beskeden.some((f) => /bokstäverna blir lägre än 15 mm\. Prova en kortare text/.test(f)), beskeden.join("\n"));
  for (const f of beskeden) assert.doesNotMatch(f, /blir (\d+) mm höga, och minst \1 mm/);
  // Tecken som typsnittet saknar skulle bli en tom ruta på halsduken.
  assert.match(((await kontrolleraPersonlig(p, { namn: "", text: "KRAM ♥" })) as { fel: string }).fel, /Tecknet ♥ går inte att sticka/);

  const h = { "x-api-key": "butikens-nyckel-i-testet" };
  const [enRad, tvaRader, grund, forLang, okand] = await Promise.all([visa({ cp: p.id, text: "Grattis Farmor" }, h), visa({ cp: p.id, text: "Grattis\nFarmor" }, h), visa({ cp: p.id, namn: "ELLA" }, h), visa({ cp: p.id, text: "A".repeat(75) }, h), visa({ cp: "finns-inte", text: "HEJ" }, h)]);
  assert.deepEqual([enRad.status, tvaRader.status, grund.status, forLang.status, okand.status], [200, 200, 200, 400, 404]);
  assert.match(enRad.headers.get("content-type") ?? "", /image\/jpeg/);
  const bilder = await Promise.all([enRad, tvaRader, grund].map(async (r) => sha(new Uint8Array(await r.arrayBuffer()))));
  assert.equal(new Set(bilder).size, 3, "varje text är sin egen halsduk");
});

test("order-API:et: texten sparas, samma igen är samma order, och en ändrad text är 409", async (t) => {
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  const p = await halsduk();
  const forsta = await createOrder(order(p.id, { text: "Grattis\nFarmor" }, "T-1"));
  assert.deepEqual(forsta.order.lines[0].personlig, { namn: "", text: "GRATTIS\nFARMOR" });
  assert.equal((await createOrder(order(p.id, { text: " grattis \n FARMOR" }, "T-1"))).existing, true);
  for (const andrad of [{ text: "Grattis\nFarfar" }, { text: "Grattis Farmor" }, { namn: "Farmor" }, undefined])
    await assert.rejects(createOrder(order(p.id, andrad, "T-1")), (e: PocError) => {
      assert.equal(e.status, 409);
      assert.match(e.message, /annan text på halsduken/);
      assert.match(e.issues?.[0].message ?? "", /Ordern har GRATTIS \/ FARMOR/);
      return true;
    });
  await assert.rejects(createOrder(order(p.id, { text: "A".repeat(75) })), (e: PocError) => e.status === 400 && e.message === "Texten går inte att sticka" && /mm/.test(e.issues?.[0].message ?? ""));
  await assert.rejects(createOrder(order(p.id, { text: "a\nb\nc" })), (e: PocError) => e.status === 400 && /två rader/.test(JSON.stringify(e.issues)));
  assert.equal((await query("SELECT 1 FROM orders")).length, 1);
});

test("spärrade ord: hela ord utan hänsyn till versaler och accenter, bara i bolaget, och felet säger inte vilket", async (t) => {
  assert.equal(sparratOrd("HÄJ på er", ["haj"]), true);
  assert.equal(sparratOrd("LASSE", ["ass"]), false);
  assert.equal(sparratOrd("a.s-s", ["ass"]), true);
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  const p = await halsduk();
  const [ok] = [await createOrder(order(p.id, { text: "Heja\nRivalen" }, "S-0"))];
  await sparaOrd("merch-mechanics", "ELLA", "u1");
  await createOrder(order(p.id, { namn: "Ella" }, "S-1"));
  await sparaOrd("craft", "rivalen\nstora rival", "u1");
  const fel = (e: PocError) => e.status === 400 && e.message === "Texten kan inte användas" && e.issues?.[0].message === ORD_FEL && !/rival/i.test(JSON.stringify(e.issues) + e.message);
  for (const personlig of [{ namn: "Rivalén" }, { text: "Heja RIVALEN!" }, { text: "Stora\nRival" }]) await assert.rejects(createOrder(order(p.id, personlig)), fel);
  // En order som redan finns läses som förut också när ordet spärrats efteråt.
  assert.deepEqual([(await createOrder(order(p.id, { text: "Heja\nRivalen" }, "S-0"))).existing, ok.existing], [true, false]);
  const nej = await visa({ cp: p.id, text: "rivalen" }, { "x-api-key": "butikens-nyckel-i-testet" });
  assert.deepEqual([nej.status, await nej.json()], [400, { error: ORD_FEL }]);
  // Beställningen: samma spärr i lagets lista, och ordern sparas inte utan texten.
  await sattHalsduken("craft", true, "u1");
  await assert.rejects(sparaUtkast({ companyId: "craft", clubId: KLUBB, kanal: "personal", anvandare: "u1", rader: [{ clubProductId: p.id, qty: 1, text: "Rivalen" }] }), (e: Error) => e.message.includes(ORD_FEL));
  assert.equal((await query("SELECT 1 FROM b2b_orders")).length, 0);
});

test("en nivå utan kundens rader: köprutan, kanalens flöde, ordern och beställningen säger alla nej", async (t) => {
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  await sattHalsduken("craft", true, "u1");
  const n = (await sparaNiva("craft", { namn: "Bas", ingar: ["wordmark"], paket: [] }, "u1")) as { id: string };
  assert.deepEqual(await sattVal("craft", { paket: null, niva: n.id }, "u1"), { ok: true });
  const p = await halsduk();
  const { kanal } = await skapaKanal("craft", "flode", { namn: "Klubbshoppen", designer: [p.designId] }, "Elin");
  const [produkt] = (await kanalensFlode(kanal, "http://localhost")).products;
  assert.deepEqual([produkt.personalizable, produkt.personalization], [false, undefined], "shoppen lovar inget som ordern nekar");
  await assert.rejects(createOrder(order(p.id, { namn: "Ella" })), (e: PocError) => e.status === 400 && /personifiera/.test(JSON.stringify(e.issues)));
  assert.equal((await visa({ cp: p.id, namn: "Ella" }, { "x-api-key": "butikens-nyckel-i-testet" })).status, 400);
  assert.equal((await sortiment("craft", KLUBB)).find((x) => x.clubProductId === p.id)?.personlig, undefined);
  await assert.rejects(sparaUtkast({ companyId: "craft", clubId: KLUBB, kanal: "personal", anvandare: "u1", rader: [{ clubProductId: p.id, qty: 1, text: "Heja" }] }), /Halsduken kan inte få namn/);
  // Nivån bestämmer när halsduken görs: tas valet bort gäller det nya halsdukar, inte den som redan säljs.
  await sattVal("craft", { paket: null, niva: null }, "u1");
  assert.equal((await kanalensFlode(kanal, "http://localhost")).products[0].personalizable, false);
});

test("från kanalens order till stickeriets filer: ett eget stickunderlag per personlig rad, och status tillbaka", async (t) => {
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  const p = await halsduk();
  const { kanal, nyckel } = await skapaKanal("craft", "flode", { namn: "Klubbshoppen", designer: [p.designId] }, "Elin");
  const [produkt] = (await kanalensFlode(kanal, "http://localhost")).products;
  assert.deepEqual([produkt.personalizable, produkt.personalization], [true, { name: true, number: true, text: true }]);
  const h = { "x-api-key": nyckel!, "content-type": "application/json" };
  const kropp = { clubId: KLUBB, externalRef: "W-1", customer: KUND, lines: [{ clubProductId: p.id, qty: 1, personlig: { namn: "Ella", nummer: "7" } }, { clubProductId: p.id, qty: 2, personlig: { text: "Grattis\nFarmor" } }, { clubProductId: p.id, qty: 5 }] };
  const svar = await lagg(new Request("http://localhost/api/v1/orders", { method: "POST", headers: h, body: JSON.stringify(kropp) }));
  assert.equal(svar.status, 201);
  const { order: o } = (await svar.json()) as { order: { id: string; number: string } };

  // Ingen rör ordern: affärssystemet bekräftar den och jobbet läggs hos stickeriet med sina filer.
  let jobb: Awaited<ReturnType<typeof listJobs>> = [];
  for (let i = 0; i < 120 && !jobb[0]?.files.length; i++) {
    await new Promise((r) => setTimeout(r, 250));
    jobb = await listJobs("stickeri");
  }
  assert.equal(jobb.length, 1);
  const s = { "x-api-key": "stickeriets-nyckel-i-testet" };
  const ctx = <T extends object>(x: T) => ({ params: Promise.resolve({ producer: "stickeri", id: jobb[0].id, ...x }) });
  const { NextRequest } = await import("next/server");
  const { jobs } = (await (await kon(new NextRequest("http://localhost/api/v1/producers/stickeri/jobs", { headers: s }), { params: Promise.resolve({ producer: "stickeri" }) })).json()) as { jobs: { id: string; files: { name: string }[] }[] };
  const bmp = jobs[0].files.map((f) => f.name).filter((n) => n.endsWith("-240x1210.bmp"));
  assert.equal(bmp.length, 3, "Ella, Farmor och halsdukarna utan namn");

  // Stickfilen är exakt den som paketet ger för raden, och bara de personliga skiljer sig från klubbens.
  const spec = readSpec(p.spec) as ScarfSpec;
  const datum = new Date(jobb[0].createdAt).toISOString().slice(0, 10);
  const vantat = await Promise.all([personligSpec(spec, { namn: "ELLA", nummer: "7" }), personligSpec(spec, { namn: "", text: "GRATTIS\nFARMOR" }), spec].map(async (x) => sha((await scarfPackage(x, datum)).pack.files.find((f) => f.name.endsWith(".bmp"))!.data)));
  assert.equal(new Set(vantat).size, 3);
  const hamtade = await Promise.all(bmp.map(async (name) => sha(new Uint8Array(await (await enFil(new Request("http://localhost/x", { headers: s }), ctx({ name }))).arrayBuffer()))));
  assert.deepEqual(hamtade, vantat);

  // Allt i en zip: arbetsordern säger vem som får vad, och varje rad har stickorder och garnlista.
  const zipsvar = await allaFiler(new Request("http://localhost/x", { headers: s }), ctx({}));
  assert.equal(zipsvar.status, 200);
  const zip = await JSZip.loadAsync(await zipsvar.arrayBuffer());
  const namnen = Object.keys(zip.files);
  assert.deepEqual(namnen.sort(), jobb[0].files.map((f) => f.name).sort());
  for (const nr of ["01", "02", "03"]) for (const slut of ["-240x1210.bmp", "stickorder.json", "garn.csv"]) assert.ok(namnen.some((n) => n.startsWith(`${nr}-`) && n.endsWith(slut)), `${nr} ${slut}`);
  const arbetsorder = await zip.file("arbetsorder.txt")!.async("string");
  assert.match(arbetsorder, /01 {2}.*ELLA 7.*1 st/);
  assert.match(arbetsorder, /02 {2}.*GRATTIS \/ FARMOR.*2 st/);
  assert.equal((await allaFiler(new Request("http://localhost/x", { headers: { "x-api-key": "fel" } }), ctx({}))).status, 401);
  assert.equal((await allaFiler(new Request("http://localhost/x", { headers: { "x-api-key": nyckel! } }), ctx({}))).status, 401, "kanalens nyckel öppnar inte stickeriets filer");

  for (const steg of [{ status: "accepterad" }, { status: "i produktion" }, { status: "skickad", tracking: "SP-1" }])
    assert.equal((await rapportera(new Request("http://localhost/x", { method: "POST", headers: { ...s, "content-type": "application/json" }, body: JSON.stringify(steg) }), ctx({}))).status, 200);
  const { orders } = (await (await status(new NextRequest("http://localhost/api/v1/orders", { headers: h }))).json()) as { orders: { number: string; status: string }[] };
  assert.deepEqual(orders.map((x) => [x.number, x.status]), [[o.number, "skickad"]]);

  // När kundens uppgifter tas bort är texten borta ur ordern och ur händelserna, och jobbet står kvar.
  await query("INSERT INTO order_events (order_id, actor, text) VALUES ($1, 'affärssystem', $2)", [o.id, `Fil 07 i ${o.number}: GRATTIS / FARMOR och ELLA 7, inte ELLA 70`]);
  await query("UPDATE production_jobs SET note = 'Garnet gick av på ELLA 7' WHERE id = $1", [jobb[0].id]);
  await purgeCustomer(KUND.email);
  const [handelse] = await query<{ text: string }>("SELECT text FROM order_events WHERE text LIKE 'Fil 07%'");
  assert.equal(handelse.text.replace("ELLA 70", "NÅGON 70"), `Fil 07 i ${o.number}: [borttaget] och [borttaget], inte NÅGON 70`, "bara hela namn och texter tas bort");
  await query("DELETE FROM order_events WHERE text LIKE 'Fil 07%'");
  const spar = JSON.stringify([await query("SELECT * FROM orders"), await query("SELECT * FROM order_lines"), await query("SELECT * FROM production_jobs"), await query("SELECT * FROM order_events"), await query("SELECT * FROM hub_outbox"), await query("SELECT * FROM larm")]);
  assert.ok(!/FARMOR|ELLA|farmor/.test(spar), "namnet och texten är borta ur ordern, fillistan, händelserna, anteckningarna och utkorgen");
  // Filerna byggs inte om utan kundens namn: då skulle de se riktiga ut men vara fel. Kön och API:et säger att de är borta.
  const { job } = (await (await ettJobb(new Request("http://localhost/x", { headers: s }), ctx({}))).json()) as { job: { files: unknown[] } };
  assert.deepEqual(job.files, []);
  await queueView("stickeri");
  assert.deepEqual((await query<{ files: unknown[] }>("SELECT files FROM production_jobs"))[0].files, []);
  for (const r of [await allaFiler(new Request("http://localhost/x", { headers: s }), ctx({})), await enFil(new Request("http://localhost/x", { headers: s }), ctx({ name: bmp[0] }))]) assert.deepEqual([r.status, await r.json()], [410, { error: "Filerna är borttagna med kundens uppgifter" }]);
});

test("beställningen: texter i lagets lista, ett stickpaket per rad, och av är som förut", async (t) => {
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  const p = await halsduk();
  const falt = async () => (await sortiment("craft", KLUBB)).find((x) => x.clubProductId === p.id)?.personlig;
  assert.equal(await falt(), undefined, "av: beställningen har inga fält för halsduken");
  const o = { companyId: "craft", clubId: KLUBB, kanal: "personal" as const, anvandare: "u1", leverans: { namn: "AIK", adress: "Gatan 1", postnr: "111 22", ort: "Solna" } };
  for (const rad of [{ text: "Heja" }, { namn: "Ella" }]) await assert.rejects(sparaUtkast({ ...o, rader: [{ clubProductId: p.id, qty: 1, ...rad }] }), /Halsduken kan inte få namn eller egen text/);
  await sattHalsduken("craft", true, "u1");
  assert.deepEqual(await falt(), { namn: true, nummer: true, stickas: true });
  await assert.rejects(sparaUtkast({ ...o, rader: [{ clubProductId: p.id, qty: 1, text: "A".repeat(75) }] }), /mm/);
  const rader = [{ clubProductId: p.id, qty: 1, text: "Grattis\nFarmor" }, { clubProductId: p.id, qty: 1, text: "GRATTIS\nfarmor" }, { clubProductId: p.id, qty: 1, namn: "Ella", nummer: "7" }, { clubProductId: p.id, qty: 10 }];
  const { order: utkast } = await sparaUtkast({ ...o, rader });
  assert.deepEqual(utkast.rader.map((r) => [r.qty, r.personlig]), [[2, { namn: "", text: "GRATTIS\nFARMOR" }], [1, { namn: "ELLA", nummer: "7" }], [10, undefined]]);
  await bekrafta(utkast.id, "craft", "u1", { godtaBrist: true, direkt: true });
  const klar = (await hamtaOrder(utkast.id, "craft"))!;
  assert.deepEqual(klar.rader.map((r) => r.personlig?.text), ["GRATTIS\nFARMOR", undefined, undefined], "bekräftelsen behåller texten");

  const zip = await JSZip.loadAsync((await namnzip(klar))!.data);
  assert.deepEqual(Object.keys(zip.files).sort(), ["stick-01-grattis-farmor.zip", "stick-02-ella-7.zip"]);
  const paket = await JSZip.loadAsync(await zip.file("stick-01-grattis-farmor.zip")!.async("uint8array"));
  const bmp = Object.keys(paket.files).find((n) => n.endsWith("-240x1210.bmp"))!;
  const vantat = (await scarfPackage(personligSpec(readSpec(p.spec) as ScarfSpec, { namn: "", text: "GRATTIS\nFARMOR" }), "2026-01-01")).pack.files.find((f) => f.name.endsWith(".bmp"))!;
  assert.equal(sha(await paket.file(bmp)!.async("uint8array")), sha(vantat.data));
  const flode = tillFlodet(klar) as { lines: { personalization?: { name: string | null; text?: string; files: string[] } }[] };
  assert.deepEqual(flode.lines.map((l) => l.personalization), [{ name: null, number: null, text: "GRATTIS\nFARMOR", files: ["stick-01-grattis-farmor.zip"] }, { name: "ELLA", number: "7", files: ["stick-02-ella-7.zip"] }, undefined]);
  assert.ok((await orderExcel([klar], { priser: false })).length > 0);

  // Lagets lista gallras med hela raden, texten också.
  const { gallraLagnamn } = await import("@/lib/b2b/gallring");
  await query("UPDATE b2b_orders SET created_at = now() - interval '40 months', updated_at = now() - interval '40 months', status = 'avbruten'");
  assert.ok((await gallraLagnamn(12, "craft")) >= 1);
  assert.doesNotMatch(JSON.stringify(await query("SELECT * FROM b2b_order_lines")), /FARMOR/);
  void inloggadSom;
});
