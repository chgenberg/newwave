import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { POST as provaMall } from "@/app/api/v1/bildmallar/[id]/prov/route";
import { GET as designMockup } from "@/app/api/v1/craft/designs/[id]/mockup/route";
import { POST as sparaDesign } from "@/app/api/v1/craft/designs/route";
import { POST as gorOmRoute } from "@/app/api/v1/craft/products/gor-om/route";
import { GET as klubbensProdukter } from "@/app/api/v1/craft/products/route";
import { GET as mockup } from "@/app/api/v1/craft/mockup/route";
import { GET as studionsKlubbar } from "@/app/api/v1/newwave/registry/route";
import { GET as exportera } from "@/app/api/v1/newwave/wordmark/export/route";
import { POST as sparaMall } from "@/app/api/v1/newwave/wordmark/templates/route";
import { KAKA, kontoNyckel } from "@/lib/konto/kaka";
import { sattRoll, skapaAnvandare, skapaSession } from "@/lib/konto/repo";
import type { Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";
import { wordmarkExportUrl, wordmarkSocialUrlNu, wordmarkUrlNu } from "@/lib/newwave/wordmark/spec";
import { nwgBaser, nwgFarg, nwgNr, nwgZon } from "@/lib/nwg/bas";
import { granskaZon, granskningsnyckel } from "@/lib/nwg/granska";
import { baseProduct, catalogProduct, pocCatalog } from "@/lib/poc/catalog";
import { clubColors, clubProductDrafts, garmentArt, garmentColor, garmentOptions, type GarmentSpec, godkandaUtkast, jobFiles, ogranskadeKlubbar, pocClub, readSpec, registryClubs } from "@/lib/poc/build";
import { createDrafts, listDrafts } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { produktMockup } from "@/lib/poc/fotoko";
import { andradeProdukter, gorOm } from "@/lib/poc/gorOm";
import { type ClubProductDraft, insertDesign, listClubProducts, upsertClubProducts } from "@/lib/poc/store";
import type { Design } from "@/lib/poc/types";
import { granskning } from "@/lib/register/granskning";
import { angraAndring, avvisaKlubb, godkannKlubb, laggTillKlubb, sparaKlubb, synkaRegister } from "@/lib/register/klubbar";
import { laggMarke, markesFiler } from "@/lib/register/marke";
import { glomProfiler } from "@/lib/register/profil";
import { klubbensTypsnitt, sparaTypsnitt } from "@/lib/register/typsnitt";
import { readAsset } from "@/lib/newwave/asset";
import { stang, testdatabas, tomKonton } from "./hjalp";

/**
 * De godkända uppgifterna i klubbregistret når allt som klubben får i handen (New Waves krav U2 4.2): tryckfilerna ur
 * studion, fotografierna och materialet – och det som redan är publicerat eller godkänt ändras inte av något som väntar.
 */

process.env.NWG_GRANSKA = "0";
createRequire(import.meta.url)("playwright-core");
/** En svensk klubb ur registret med godkänt vektormärke. */
const KLUBB = "aik-friidrott";
const GRON = "#0B7A3B";

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, club_registry, club_registry_log, register_meta, club_marks, club_fonts, design_events, image_templates, poc_content_drafts, poc_garment_photos CASCADE");
  glomProfiler();
});
after(stang);

const SKOLD = (farg = "#1B4F9C") => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240"><path d="M10 10H190V130C190 190 140 220 100 235C60 220 10 190 10 130Z" fill="${farg}"/><path d="M30 30H170V60H30Z" fill="#F2C230"/></svg>`);
const JA = { userId: "elin", ratt: true };
const NU = () => new Date().toISOString();
const design = (companyId = "craft") => insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId });
/** En uppladdad design: en svart ring på genomskinlig botten, som ritas i klubbens färg. */
async function uppladdad(rights?: string) {
  const png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><circle cx="200" cy="150" r="110" fill="none" stroke="#000" stroke-width="60"/></svg>`)).png().toBuffer();
  return insertDesign({ name: "Ringen", source: { type: "fil", artUrl: `data:image/png;base64,${png.toString("base64")}`, ...(rights ? { rights } : {}) }, companyId: "craft" });
}
/** Ett ljust plagg: där trycks klubbens färg (på mörka blir texten vit). */
const ljust = (hex: string) => [1, 3, 5].every((i) => parseInt(hex.slice(i, i + 2), 16) > 215);
async function utkast(d: Design, klubb: string, opts: Parameters<typeof clubProductDrafts>[3] = {}): Promise<ClubProductDraft | null> {
  if (!nwgBaser().length) return null;
  for (const p of pocCatalog().filter((x) => x.kind === "plagg")) {
    const [u] = godkandaUtkast(await clubProductDrafts(d, [klubb], [p.sku], opts)).ok;
    const s = u && readSpec(u.spec);
    if (s?.kind === "plagg" && s.product.baseId.startsWith("nwg-") && ljust(s.product.garment)) return u;
  }
  return null;
}
const plagg = (u: { spec?: Record<string, unknown> }) => readSpec(u.spec!) as GarmentSpec;
/** Rättar registrets klubb och godkänner det. */
async function ratta(a: Parameters<typeof sparaKlubb>[1], id = KLUBB) {
  await sparaKlubb(id, a, "johan");
  await godkannKlubb(id, "sara");
}
/** Hur många bildpunkter som har färgen. */
async function punkter(bild: Buffer, hex: string, tolerans = 40) {
  const { data } = await sharp(bild).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) < tolerans) n++;
  return n;
}
async function som(roll: Roll, bolag = "craft"): Promise<string> {
  const a = await skapaAnvandare({ email: `${roll}-${bolag}@exempel.se`, name: roll });
  await sattRoll(a.id, bolag, roll);
  const s = await skapaSession(a.id, "test", bolag);
  return `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}`;
}
const req = (url: string, kaka: string | null, body?: FormData | object) =>
  new Request(`http://localhost${url}`, {
    ...(body ? { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
    headers: { ...(kaka ? { cookie: kaka } : {}), ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}) },
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
/** Jobbets filer till tryckeriet för en produkt. */
async function tryckeriet(p: Awaited<ReturnType<typeof upsertClubProducts>>[number]) {
  const rad = { id: `rad-${p.id}-${Math.random()}`, clubProductId: p.id, title: p.title, sku: p.sku, size: "M", qty: 1, priceSek: 1 };
  return jobFiles({ id: `jobb-${Math.random()}`, orderNumber: "1", producer: "tryckeri", lineIds: [], createdAt: NU() }, [rad as never], [p]);
}

test("tryckfilerna ur studion: en rättad färg når zip-filen direkt, som förhandsbilden", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  await synkaRegister({ tvinga: true });
  const spec = { template: "kapsel", icon: true, ornament: true };
  const adress = wordmarkExportUrl(spec, KLUBB, { method: "transfer", product: "p001", cm: 25, garment: "#FFFFFF" });
  for (const a of [adress, wordmarkUrlNu(spec, KLUBB, "light", 800), wordmarkSocialUrlNu(spec, KLUBB, "profil")]) assert.match(a, /&pf=nu/, a);
  const vektorn = async () => {
    const svar = await exportera(req(adress, null));
    assert.equal(svar.status, 200);
    const zip = await JSZip.loadAsync(await svar.arrayBuffer());
    return { svg: await zip.file(/-original\.svg$/)[0].async("string"), text: await zip.file("specifikation.txt")!.async("string") };
  };
  const fore = await vektorn();
  assert.equal(fore.svg.toUpperCase().includes(GRON), false);
  // Samma adress en gång till efter godkännandet: filerna får inte vara de förra.
  await ratta({ namn: "Friidrott Rättnamn", farger: [GRON, "#FFFFFF"] });
  const efter = await vektorn();
  assert.equal(efter.svg.toUpperCase().includes(GRON), true, "den godkända färgen i originalet");
  assert.match(efter.text, /^Friidrott Rättnamn – /);
});

test("en produkt trycks aldrig med gamla uppgifter i tysthet när de sparade saknas", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  await synkaRegister({ tvinga: true });
  await ratta({ farger: [GRON, "#FFFFFF"] });
  const u = await utkast(await design(), KLUBB);
  if (!u) return t.skip("New Waves sortiment finns inte här");
  const [p] = await upsertClubProducts([{ ...u, status: "publicerad" }]);
  const ratt = await tryckeriet(p);
  assert.match(ratt.find((f) => /-original\.svg$/.test(f.name))!.data.toString("utf8").toUpperCase(), new RegExp(GRON));

  const s = plagg(p);
  // Namnet klubben fått i designen hindrar inte att den godkända färgen trycks.
  assert.ok(s.design.type === "ordmall");
  const medNamn = { ...p, spec: { ...s, design: { ...s.design, wordmark: { ...s.design.wordmark, names: { [KLUBB]: { name1: "AIK", name2: "FRIIDROTT" } } } } } as unknown as Record<string, unknown> };
  assert.match((await tryckeriet(medNamn)).find((f) => /-original\.svg$/.test(f.name))!.data.toString("utf8").toUpperCase(), new RegExp(GRON));

  const utan = { ...p, spec: { ...s, profil: "0123456789abcdef" } as unknown as Record<string, unknown> };
  assert.equal(await garmentArt(plagg(utan)), null);
  const filer = await tryckeriet(utan);
  assert.equal(filer.some((f) => /-original\.svg$/.test(f.name)), false, "inget att trycka fel med");
  assert.match(filer.map((f) => f.data.toString("utf8")).join("\n"), /sparade uppgifter saknas/i);
});

test("fotografierna till klubben görs av plagget med de godkända uppgifterna", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  await synkaRegister({ tvinga: true });
  const d = await design();
  const gammal = await utkast(d, KLUBB);
  if (!gammal) return t.skip("New Waves sortiment finns inte här");
  const [p1] = await upsertClubProducts([{ ...gammal, status: "publicerad" }]);
  const fore = (await produktMockup(p1, 800))!;
  await ratta({ farger: [GRON, "#FFFFFF"] });
  assert.ok((await punkter(fore, GRON)) < 50);
  assert.deepEqual(await produktMockup(p1, 800), fore, "den publicerade ser ut som förut");
  const nytt = (await utkast(d, KLUBB, { colors: { [gammal.sku]: plagg(gammal).product.garment } }))!;
  const [p2] = await upsertClubProducts([{ ...nytt, status: "publicerad" }]);
  const efter = (await produktMockup(p2, 800))!;
  assert.ok((await punkter(efter, GRON)) > 500, `${await punkter(efter, GRON)} gröna punkter`);
  // Samma bild som mockupen i shoppen.
  const iShoppen = await mockup(req(p2.mockupUrl, null));
  assert.equal(iShoppen.status, 200);
  assert.ok((await punkter(Buffer.from(await iShoppen.arrayBuffer()), GRON)) > 500);
});

test("en publicerad produkt med uppladdad design byter inte färg i shoppen när klubbens färger rättas", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  await synkaRegister({ tvinga: true });
  const d = await uppladdad();
  const u = await utkast(d, KLUBB);
  if (!u) return t.skip("New Waves sortiment finns inte här");
  const [p] = await upsertClubProducts([{ ...u, status: "publicerad" }]);
  assert.doesNotMatch(p.mockupUrl, /pf=/);
  const visa = async (adress: string) => {
    const svar = adress.includes("/designs/") ? await designMockup(req(adress, null), ctx(d.id)) : await mockup(req(adress, null));
    assert.equal(svar.status, 200, adress);
    return Buffer.from(await svar.arrayBuffer());
  };
  const fore = await visa(p.mockupUrl);
  await ratta({ farger: [GRON, "#FFFFFF"] });
  assert.deepEqual(await visa(p.mockupUrl), fore);
  // Också i den mindre storleken som listorna visar, och för klubben när den avvisats.
  const liten = p.mockupUrl.replace("&s=800", "&s=480");
  const litenFore = await visa(liten);
  assert.ok((await punkter(litenFore, GRON)) < 30);
  await avvisaKlubb(KLUBB, "sara");
  assert.deepEqual(await visa(liten), litenFore);
  await godkannKlubb(KLUBB, "sara");
  // En ny förhandsbild har den rättade färgen, och den publicerade erbjuds att göras om.
  const nytt = (await utkast(d, KLUBB))!;
  assert.match(nytt.mockupUrl, /pf=/);
  assert.notDeepEqual(await visa(nytt.mockupUrl), fore);
  assert.deepEqual((await andradeProdukter({ bolag: "craft" })).map((a) => [a.id, a.falt]), [[p.id, ["farger"]]]);
});

test("ett märke från tiden innan märkena sparades för sig gäller tills det nya godkänts, och går att få tillbaka", async () => {
  const k = await laggTillKlubb({ namn: "Gamla Märket", farger: ["#112233"] }, "johan");
  const gammalt = await sharp({ create: { width: 60, height: 60, channels: 4, background: "#AA0000" } }).png().toBuffer();
  await query("UPDATE club_registry SET logo = $2, logo_type = 'image/png', status = 'godkand', approved_at = now(), approved_by = 'sara' WHERE club_id = $1", [k.id, gammalt]);
  glomProfiler();
  const adress = (await pocClub(k.id))!.logo;
  assert.deepEqual(await readAsset(adress), gammalt);

  await laggMarke(k.id, SKOLD(), "image/svg+xml", JA);
  const under = (await pocClub(k.id))!.logo;
  assert.deepEqual(await readAsset(under), gammalt, "det ogranskade märket används inte");
  assert.deepEqual(await readAsset(adress), gammalt, "och en produkt med den gamla adressen byter inte märke");
  assert.equal((await registryClubs()).find((r) => r[0] === k.id)?.[8], "", "en bild går fortfarande inte att trycka");

  assert.equal(await angraAndring(k.id, "sara"), true);
  assert.deepEqual((await query<{ logo: Buffer }>("SELECT logo FROM club_registry WHERE club_id = $1", [k.id]))[0].logo, gammalt);
  await laggMarke(k.id, SKOLD(), "image/svg+xml", JA);
  await godkannKlubb(k.id, "sara");
  assert.notDeepEqual(await readAsset((await pocClub(k.id))!.logo), gammalt);
  assert.equal((await registryClubs()).find((r) => r[0] === k.id)?.[8], "1");
});

test("samma fil en gång till: ett märke som inte gick att göra till vektor då blir det nu", async () => {
  const k = await laggTillKlubb({ namn: "Andra Försöket" }, "johan");
  const forsta = await laggMarke(k.id, SKOLD(), "image/svg+xml", JA);
  assert.ok("marke" in forsta);
  await query("UPDATE club_marks SET svg = NULL, png = NULL, method = '', problem = 'Gick inte' WHERE club_id = $1", [k.id]);
  assert.equal((await markesFiler(k.id, forsta.marke.hash)) !== null, true);
  const igen = await laggMarke(k.id, SKOLD(), "image/svg+xml", JA);
  assert.ok("marke" in igen);
  assert.deepEqual([igen.marke.hash, igen.marke.vektor, igen.marke.metod, igen.marke.problem], [forsta.marke.hash, true, "vektor", undefined]);
  assert.match((await markesFiler(k.id, igen.marke.hash))?.svg ?? "", /^<svg/);
});

test("Gör om tar hela klubben, några i taget, och loggar bara designerna som gjordes om", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  await synkaRegister({ tvinga: true });
  const forsta = await design();
  const u = await utkast(forsta, KLUBB);
  if (!u) return t.skip("New Waves sortiment finns inte här");
  const designer = [forsta];
  while (designer.length < 42) designer.push(await design());
  await upsertClubProducts(designer.map((d) => ({ ...u, designId: d.id, spec: { ...u.spec, design: { ...plagg(u).design, id: d.id } }, status: "publicerad" as const })));
  // Den äldsta har ett plagg som inte säljs längre: den ska inte hindra resten. (De andra är skapade samtidigt, så ordningen mellan dem är slumpad.)
  await query("UPDATE club_products SET sku = 'finns-inte-langre', created_at = now() - interval '1 hour' WHERE design_id = $1", [forsta.id]);
  await ratta({ farger: [GRON, "#FFFFFF"] });
  const admin = await som("admin");
  type Svar = { gjorda: number; hoppade: number; kvar: string[] };
  const ett = (await (await gorOmRoute(req("/x", admin, { clubId: KLUBB }))).json()) as Svar;
  assert.deepEqual([ett.gjorda, ett.hoppade, ett.kvar.length], [39, 1, 2]);
  const tva = (await (await gorOmRoute(req("/x", admin, { clubId: KLUBB, ids: ett.kvar }))).json()) as Svar;
  assert.deepEqual([tva.gjorda, tva.hoppade, tva.kvar], [2, 0, []]);
  assert.deepEqual((await andradeProdukter({ bolag: "craft" })).map((a) => a.designId), [forsta.id]);
  const loggade = await query<{ design_id: string }>("SELECT design_id FROM design_events WHERE handelse = 'publicerad'");
  assert.equal(loggade.length, 41);
  assert.equal(loggade.some((l) => l.design_id === forsta.id), false);
});

test("materialet följer med när produkterna görs om, men inte det som redan är skickat", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  await synkaRegister({ tvinga: true });
  const [d, skickad] = [await design(), await design()];
  const u = await utkast(d, KLUBB);
  if (!u) return t.skip("New Waves sortiment finns inte här");
  const rader = await upsertClubProducts([d, skickad].map((x) => ({ ...u, designId: x.id, status: "publicerad" as const })));
  for (const x of [d, skickad]) await createDrafts(x.id, [KLUBB], { origin: "https://exempel.se" });
  await query("UPDATE poc_content_drafts SET ai = '{}'::jsonb, texts = jsonb_set(texts, '{instagram}', '\"Gammal AI-text\"') WHERE design_id = $1", [d.id]);
  await query("UPDATE poc_content_drafts SET status = 'skickat' WHERE design_id = $1", [skickad.id]);
  for (const p of rader) await query("INSERT INTO poc_garment_photos (club_product_id, club_id, design_id, url, season, place, model, cost_sek, nyckel) VALUES ($1, $2, $3, '/x.jpg', '', '', '', 0, 'x')", [p.id, KLUBB, p.designId]);
  const las = async (x: Design) => (await listDrafts({ bolag: "craft", designId: x.id }))[0];
  const skickatFore = await las(skickad);

  await ratta({ namn: "Friidrott Rättnamn" });
  assert.equal((await gorOm(rader.map((p) => p.id), "craft")).gjorda, 2);
  const nu = await las(d);
  assert.equal(nu.clubName, "Friidrott Rättnamn");
  assert.match(nu.products[0].mockupUrl, /pf=/);
  assert.match(nu.texts.instagram, /Friidrott Rättnamn/);
  assert.match(`${nu.mail.subject} ${nu.mail.body}`, /Friidrott Rättnamn/);
  const efter = await las(skickad);
  assert.deepEqual([efter.clubName, efter.products, efter.texts], [skickatFore.clubName, skickatFore.products, skickatFore.texts]);
  assert.deepEqual((await query("SELECT design_id FROM poc_garment_photos")).map((r) => r.design_id), [skickad.id], "fotot av det förra plagget görs om");
});

test("ett smeknamn med blanksteg följs upp som andra: rättas det syns produkten bland dem att göra om", async (t) => {
  const k = await laggTillKlubb({ namn: "Provlaget", smeknamn: "De  Blå", farger: ["#1B4F9C", "#FFFFFF"] }, "johan");
  await laggMarke(k.id, SKOLD(), "image/svg+xml", JA);
  await godkannKlubb(k.id, "sara");
  await synkaRegister({ tvinga: true });
  const u = await utkast(await design(), k.id, { variants: { [k.id]: [{ main: { from: "smeknamn" }, sub: { from: "mall" } }] } });
  if (!u) return t.skip("New Waves sortiment finns inte här");
  await upsertClubProducts([{ ...u, status: "publicerad" }]);
  await ratta({ smeknamn: "De Blåa" }, k.id);
  assert.deepEqual((await andradeProdukter({ bolag: "craft" })).map((a) => a.falt), [["smeknamn"]]);
});

test("ett typsnitt som ett bolag fått av klubben används inte åt ett annat bolag", async () => {
  const fil = (await import("node:fs")).readFileSync("assets/fonts/wordmark/kavoon.ttf");
  assert.deepEqual(await sparaTypsnitt("Klubbens Grotesk", fil, { userId: "johan", bolag: "craft", ratt: true }), { ok: true });
  assert.match((await klubbensTypsnitt({ heading: "Klubbens Grotesk" }, "craft")).val?.rubrik ?? "", /^fil:/);
  assert.deepEqual(await klubbensTypsnitt({ heading: "Klubbens Grotesk" }, "merch-mechanics"), { val: null, saknas: ["Klubbens Grotesk"] });
  assert.deepEqual(await klubbensTypsnitt({ heading: "Klubbens Grotesk" }, null), { val: null, saknas: ["Klubbens Grotesk"] });
});

test("rätten följer filen: en annan fil med hänvisning till en gammal design eller ett sparat wordmark nekas", async () => {
  const designer = await som("designer");
  const nu = NU();
  const forra = await uppladdad(nu);
  const annan = SKOLD("#FF00FF");
  const f = new FormData();
  f.set("name", "Förra årets igen");
  f.set("fran", forra.id);
  f.set("file", new File([annan], "annan.svg", { type: "image/svg+xml" }));
  const svar = await sparaDesign(req("/x", designer, f));
  assert.equal(svar.status, 200);
  const [ny] = await query<{ source: { artUrl: string; rights: string } }>("SELECT source FROM designs WHERE name = 'Förra årets igen'");
  assert.ok(forra.source.type === "fil");
  assert.deepEqual([ny.source.artUrl, ny.source.rights], [forra.source.artUrl, nu], "den gamla filen, med sin bekräftelse");

  const { findTemplate } = await import("@/lib/newwave/wordmark/store");
  const kapsel = (await findTemplate("kapsel"))!;
  const kopia = (layers: unknown[]) => ({ template: { ...kapsel, id: "prov-kopia", name: "Prov", layers }, source: "import", kopia: "kapsel" });
  const lager = { kind: "art", box: { x: 0, y: 0, w: 10, h: 10 }, viewBox: [0, 0, 10, 10], svg: '<path d="M0 0H10V10Z" fill="{primary}"/>' };
  const nej = await sparaMall(req("/x", designer, kopia([...kapsel.layers, lager])));
  assert.equal(nej.status, 400);
  assert.match(((await nej.json()) as { error: string }).error, /rätt att använda/);
});

test("studions klubbval: godkända uppgifter och bolagets egna klubbar, men inga avvisade eller andras", async (t) => {
  await synkaRegister({ tvinga: true });
  if (!(await registryClubs()).length) return t.skip("registret finns inte här");
  const [craft, mm] = [await som("designer"), await som("designer", "merch-mechanics")];
  const egen = await laggTillKlubb({ namn: "Zebraklubben", land: "DE" }, "johan", "manuell", undefined, "craft");
  type Sida = { total: number; items: { id: string; name: string; logo?: string; vector?: { k: string } }[] };
  const sok = async (kaka: string, q: string, valbara = true) => (await (await studionsKlubbar(req(`/api/v1/newwave/registry?q=${encodeURIComponent(q)}${valbara ? "&valbara=1" : ""}`, kaka))).json()) as Sida;
  assert.equal((await sok(craft, "Zebraklubben")).total, 0, "ogranskad");
  // Utan märke finns ingen bild att hämta: klubbvalet i flödet visar initialerna.
  const utanMarke = (await ogranskadeKlubbar(new Set())).rader.find((r) => r[0] === egen.id);
  assert.deepEqual([utanMarke?.[6], utanMarke?.[10]], ["", ""]);
  await laggMarke(egen.id, SKOLD(), "image/svg+xml", JA);
  await godkannKlubb(egen.id, "sara");
  assert.deepEqual((await sok(craft, "Zebraklubben")).items.map((c) => [c.id, c.vector?.k, c.logo?.includes("/logga?v=")]), [[egen.id, "godkand", true]]);
  assert.equal((await sok(mm, "Zebraklubben")).total, 0);
  // Utan `valbara` är svaret som förut: stickmotorns klubbval frågar så.
  assert.equal((await sok(craft, "Zebraklubben", false)).total, 0);
  await ratta({ namn: "Rättad Friidrott" });
  assert.deepEqual((await sok(craft, "Rättad Friidrott")).items.map((c) => c.id), [KLUBB]);
  await avvisaKlubb(KLUBB, "sara");
  assert.equal((await sok(craft, "Friidrott")).items.some((c) => c.id === KLUBB), false);
});

test("en avvisad klubbs shop går att tömma, och bildmallarna ritas inte för ett annat bolags klubb", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  await synkaRegister({ tvinga: true });
  const u = await utkast(await design(), KLUBB);
  if (!u) return t.skip("New Waves sortiment finns inte här");
  await upsertClubProducts([{ ...u, status: "publicerad" }]);
  const [craft, mm] = [await som("admin"), await som("admin", "merch-mechanics")];
  const las = async (kaka: string) => (await (await klubbensProdukter(req(`/x?clubId=${KLUBB}`, kaka))).json()) as { avvisad?: string; products: unknown[] };
  assert.equal((await las(craft)).avvisad, undefined);
  await avvisaKlubb(KLUBB, "sara", "Fel märke");
  const svar = await las(craft);
  assert.ok(svar.avvisad);
  assert.equal(svar.products.length, 1);
  assert.deepEqual(await las(mm), { products: [], andrade: { ids: [], vad: "" } });
  const { undantag } = await import("@/lib/register/undantag");
  assert.deepEqual((await undantag({ bolag: "craft", slag: "stoppad" })).rader.map((x) => [x.id, x.iShoppen]), [[KLUBB, 1]]);

  const egen = await laggTillKlubb({ namn: "Bara Crafts" }, "elin", "manuell", undefined, "craft");
  const ytor = [{ id: "brost", etikett: "Bröstet", yta: { quad: [[0.4, 0.3], [0.6, 0.3], [0.6, 0.45], [0.4, 0.45]] }, metod: "tryck", mork: false, mjuk: true, motiv: "marke" }];
  // Fel bolag stannar på klubben (403), rätt bolag kommer förbi den och till att mallen inte finns (404).
  for (const [kaka, status] of [[mm, 403], [craft, 404]] as const) assert.equal((await provaMall(req("/x", kaka, { ytor, clubId: egen.id }), ctx("bm-000000000000"))).status, status);
  assert.equal((await listClubProducts({ bolag: "merch-mechanics" })).length, 0);
});

test("granskaren ser vad som föreslås, också för en klubb som ingen har godkänt än", async (t) => {
  await synkaRegister({ tvinga: true });
  const far = { andra: false, godkanna: true };
  const ser = async (id: string) => {
    const g = (await granskning(id, far))!;
    return { forsta: g.forsta, rader: Object.fromEntries(g.andringar.map((a) => [a.falt, [a.fore, a.efter]])) };
  };
  // En egen klubb första gången: alla uppgifterna, utan namnet, färgerna och märket som redan visas.
  const egen = await laggTillKlubb({ namn: "SV Provdorf", smeknamn: "Die Prover", land: "DE", typ: "lag", sport: "Fußball", farger: ["#112233"], typsnitt: { heading: "Oswald" } }, "johan", "manuell", undefined, "craft");
  assert.deepEqual(await ser(egen.id), { forsta: true, rader: { Smeknamn: ["", "Die Prover"], Typ: ["", "Lag"], Land: ["", "Tyskland"], Sport: ["", "Fußball"], Typsnitt: ["", "Oswald"] } });
  await godkannKlubb(egen.id, "sara");
  assert.deepEqual(await ser(egen.id), { forsta: false, rader: {} });
  await sparaKlubb(egen.id, { smeknamn: "Die Neuen" }, "johan");
  assert.deepEqual(await ser(egen.id), { forsta: false, rader: { Smeknamn: ["Die Prover", "Die Neuen"] } });

  const [fran] = await query<{ namn: string; farger: string[] }>("SELECT reg_name AS namn, reg_colors AS farger FROM club_registry WHERE club_id = $1", [KLUBB]);
  if (!fran) return t.skip("registret finns inte här");
  assert.deepEqual(await ser(KLUBB), { forsta: false, rader: {} }, "ingen har ändrat något");
  // Registrets klubb står kvar som "Att granska" när en designer föreslår något: förslaget måste synas ändå.
  await sparaKlubb(KLUBB, { smeknamn: "Gnaget", farger: [GRON] }, "johan");
  assert.deepEqual(await ser(KLUBB), { forsta: false, rader: { Smeknamn: ["", "Gnaget"], Färger: [fran.farger.join(" ").toUpperCase(), GRON] } });
});

test("Gör om ändrar bara klubbens uppgifter: ytan, justeringen, plagget och en egen text står kvar", async (t) => {
  const k = await laggTillKlubb({ namn: "Provlaget Söder", farger: ["#1B4F9C"] }, "johan");
  await laggMarke(k.id, SKOLD(), "image/svg+xml", JA);
  await godkannKlubb(k.id, "sara");
  await synkaRegister({ tvinga: true });
  const zones = Object.fromEntries(pocCatalog().map((p) => [p.sku, "vanster" as const]));
  const variants = { [k.id]: [{ main: { from: "egen" as const, text: "Vi Är Söder" }, sub: { from: "kortnamn" as const } }] };
  const u = await utkast(await design(), k.id, { zones, variants });
  if (!u) return t.skip("New Waves sortiment finns inte här");
  const s = plagg(u);
  assert.match(s.print.zone, /^vanster/);
  const justering = { skala: 0.8 };
  const stopp = { besked: "stoppad" as const, yta: s.review!.yta, skal: "Provstopp" };
  const havd = { av: "Sara", at: NU(), motivering: "Ser bra ut" };
  // Tre produkter i samma yta, som bildgranskaren sedan stoppar i färgen: en hävd, en hävd och justerad, en utan hävning.
  const [d2, d3] = [await design(), await design()];
  const [a, b, c] = await upsertClubProducts([
    { ...u, spec: { ...s, review: { ...stopp, havd } }, status: "publicerad" },
    { ...u, designId: d2.id, spec: { ...s, print: { ...s.print, justering }, review: { ...stopp, havd } }, status: "publicerad" },
    { ...u, designId: d3.id, status: "publicerad" },
  ]);
  const nr = nwgNr(s.product.baseId);
  const [zon, farg] = [nwgZon(nr, s.print.zone)!, nwgFarg(nr, s.product.garment)!];
  await granskaZon(nr, farg.kod, zon);
  await query("INSERT INTO nwg_granskningar (nyckel, nr, fargkod, zon, godkand, hinder, utanfor, motivering, modell) VALUES ($1, $2, $3, $4, false, '[]', false, 'Provstopp', 'prov') ON CONFLICT (nyckel) DO UPDATE SET godkand = false, motivering = 'Provstopp'", [granskningsnyckel(nr, farg.kod, zon), nr, farg.kod, zon.id]);
  try {
    await ratta({ farger: ["#0B7A3B"] }, k.id);
    const r = await gorOm([a.id, b.id, c.id], "craft");
    assert.deepEqual([r.gjorda, r.hoppade, r.annanFarg, r.stoppade.map((x) => [x.designId, x.skal])], [2, 0, 0, [[d3.id, "Provstopp"]]]);
    const nu = new Map((await listClubProducts({ bolag: "craft" })).map((p) => [p.id, plagg(p)]));
    for (const p of [a, b]) {
      const n = nu.get(p.id)!;
      assert.deepEqual([n.print.zone, n.product, n.review?.havd, n.club.colors], [s.print.zone, s.product, havd, clubColors(["#0B7A3B"])]);
      assert.deepEqual(n.design.type === "ordmall" && [n.design.variant?.main, n.design.variant?.sub], s.design.type === "ordmall" && [s.design.variant?.main, s.design.variant?.sub]);
    }
    assert.deepEqual(nu.get(b.id)!.print.justering, justering);
    assert.deepEqual(nu.get(c.id), plagg(c), "den stoppade är precis som den var, i stället för att trycket flyttas");
  } finally {
    await query("DELETE FROM nwg_granskningar WHERE modell = 'prov'");
  }
});

test("plagget byts när produkten görs om bara om trycket slutade synas", async (t) => {
  const sku = pocCatalog().find((p) => p.kind === "plagg" && baseProduct(p) && !baseProduct(p)!.id.startsWith("nwg-"))?.sku;
  if (!sku) return t.skip("inget plagg att prova");
  const [p, d] = [catalogProduct(sku)!, await design()];
  const base = baseProduct(p)!;
  const valj = (nya: string[], garment: string, forra: string[]) => garmentColor(p, base, d, clubColors(nya), undefined, { garment, zone: "brost", klubbfarger: clubColors(forra) }).hex;
  // En blå klubb blir grön: trycket syns lika bra som förut på det ljusa och det svarta plagget, så de är kvar.
  const ljusa = garmentOptions(p, base).map((o) => o.hex).filter(ljust);
  assert.ok(ljusa.length);
  for (const garment of ["#111111", ...ljusa]) assert.equal(valj(["#0B7A3B"], garment, ["#1B4F9C"]), garment);
  // Blått syns på det ljusa plagget. Gula detaljer gör det inte: klubben som får gult får ett annat plagg.
  const [syntes, synsInte] = [["#1B4F9C"], ["#6A1B9A", "#FAF224"]];
  const nytt = valj(synsInte, ljusa[0], syntes);
  assert.equal(valj(syntes, ljusa[0], synsInte), ljusa[0]);
  assert.equal(valj(synsInte, ljusa[0], synsInte), ljusa[0], "det syntes inte bättre förut");
  assert.notEqual(nytt, ljusa[0]);
  assert.equal(nytt, garmentColor(p, base, d, clubColors(synsInte)).hex, "samma val som för en ny produkt");
});
