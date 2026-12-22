import "./hjalp";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { GET as hamtaFoto } from "@/app/api/v1/craft/egna/foto/[id]/route";
import { POST as laddaUppFoto } from "@/app/api/v1/craft/egna/foto/route";
import { GET as hamtaUnderlag } from "@/app/api/v1/craft/egna/underlag/[id]/route";
import { POST as publicera } from "@/app/api/v1/craft/designs/[id]/publish/route";
import { GET as hamtaOrderfil } from "@/app/api/v1/orders/[id]/filer/route";
import { productOptions } from "@/components/poc/craft/catalogOptions";
import { sparaDelar } from "@/lib/delar/lagring";
import { delarnasLage } from "@/lib/delar/tryck";
import { artikelregister, hittaArtikel } from "@/lib/forsaljning/para";
import { egetMotiv, importeraEgna } from "@/lib/egna/bildmallar";
import { sparaFoto } from "@/lib/egna/foto";
import { andraEgen, anvandning, aterstallRegel, doljEgen, egenGrupp, egnaFor, laggKategori, laddaEgna, oanvandaEgna, raderaEgna, regelFor, skapaEgen, sparaRegel, taBortEgen, taBortKategori } from "@/lib/egna/lager";
import { egenIFoto } from "@/lib/egna/ord";
import { type EgetFoto, REGELFORSLAG } from "@/lib/egna/typer";
import { listaMallar } from "@/lib/bildmallar/mallar";
import { rendera, type Yta } from "@/lib/bildmallar/motor";
import { franMotor, tillMotor } from "@/lib/bildmallar/redigera";
import { valbaraProdukter } from "@/lib/bolag/produkter";
import type { Roll } from "@/lib/konto/roller";
import { exportDel, exporten, startaExport, taBortExport, vantaExporter } from "@/lib/koppling/export";
import { arNwgProdukt } from "@/lib/nwg/stil";
import { kategoriSql } from "@/lib/oversikt/kategori";
import { clubProductDrafts, egenProduktbild, egetUnderlag, type GarmentSpec, godkandaUtkast, pocClub, readSpec } from "@/lib/poc/build";
import { catalogProduct, pocCatalog, sellable } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign, listClubProducts, upsertClubProducts } from "@/lib/poc/store";
import { raderingsplan } from "@/lib/radering";
import { godkannKlubb, sparaKlubb, synkaRegister } from "@/lib/register/klubbar";
import { laggMarke } from "@/lib/register/marke";
import { glomProfiler } from "@/lib/register/profil";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Bolagens egna produkter (krav U1 2, U2 5.1–5.3): katalogen, versionerna, reglerna, filerna per teknik och bolagsspärren. */

createRequire(import.meta.url)("playwright-core");
const KLUBB = "aik-friidrott";
const MERCH = "merch-mechanics";
const TOMMER = "TRUNCATE designs, club_products, orders, order_lines, production_jobs, egna_produkter, egna_produkt_versioner, egna_produkt_foton, produktkategorier, teknikregler, bolag_produkter, image_templates, image_runs, image_results, exporter CASCADE";

/** En påhittad produktbild: en färgad form på vit botten. */
const bild = (hex: string) =>
  sharp({ create: { width: 900, height: 900, channels: 3, background: "#FFFFFF" } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect x="250" y="150" width="400" height="600" rx="40" fill="${hex}"/></svg>`) }])
    .jpeg({ quality: 95 })
    .toBuffer();
async function foto(hex: string, bolag = "craft"): Promise<EgetFoto> {
  const f = await sparaFoto(bolag, await bild(hex), "prov");
  if ("fel" in f) throw new Error(f.fel);
  return f;
}
const yta = (o: object = {}) => ({ id: "yta-a", namn: "Fram", vy: "fram", x: 0.2, y: 0.4, w: 0.6, h: 0.25, breddMm: 80, hojdMm: 50, teknik: "vavt", motiv: "bada", form: "rektangel", ...o });
const upptagen = (s: string) => Boolean(catalogProduct(s));
async function lagg(sku: string, o: object = {}, bolag = "craft", hex = "#1A1A1C"): Promise<string> {
  const r = await skapaEgen(bolag, sku, { namn: "Lagermössa", kategori: "mossa", prisKr: 129, storlekar: ["One size"], farger: [{ namn: "Svart", hex, foton: { fram: await foto(hex, bolag) } }], ytor: [yta()], ...o }, "prov", upptagen);
  if ("fel" in r) throw new Error(r.fel);
  return r.id;
}
const fel = (r: object) => ("fel" in r ? String(r.fel) : "");
const design = (companyId = "craft") => insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId });
const klubbenFinns = async () => Boolean(await pocClub(KLUBB));

before(async () => {
  await testdatabas();
  // Modulen läses först: annars kan två samtidiga läsningar av den krocka i testkörningen.
  await import("@/lib/newwave/grasrot/shop");
  await (await import("@/lib/poc/content")).modelCosts();
  await (await import("@/lib/nwg/stil")).stil("finns-inte");
});
beforeEach(async () => {
  await query(TOMMER);
  await tomKonton();
  await laddaEgna();
});
after(async () => {
  await query(TOMMER);
  await stang();
});

test("utan egna produkter är katalogen och valen som förut", async () => {
  assert.ok(!pocCatalog().some((p) => p.source === "egen"));
  const val = await productOptions({ bolag: "craft" });
  assert.ok(val.length > 0 && val.every((p) => !p.egen));
});

test("en egen produkt blir valbar i sitt eget bolag och aldrig i ett annat", async () => {
  await lagg("LM-1");
  assert.equal(catalogProduct("LM-1")?.source, "egen");
  assert.ok(sellable("LM-1"));
  const [hos, andra] = await Promise.all([productOptions({ bolag: "craft" }), productOptions({ bolag: MERCH })]);
  const p = hos.find((x) => x.sku === "LM-1");
  assert.ok(p?.egen);
  assert.deepEqual(p?.zones?.map((z) => z.id), ["yta-a", "yta-a-m"], "ytan går att välja med designen eller klubbmärket");
  assert.ok(!andra.some((x) => x.sku === "LM-1"));
  assert.deepEqual([await valbaraProdukter("craft", ["LM-1"]), await valbaraProdukter(MERCH, ["LM-1"])], [["LM-1"], []]);
});

test("produkten kontrolleras innan den sparas, med ett klart besked", async () => {
  const f = await foto("#1A1A1C");
  const ok = { namn: "Mössa", kategori: "mossa", storlekar: ["One size"], farger: [{ namn: "Svart", hex: "#1a1a1c", foton: { fram: f } }], ytor: [yta()] };
  const nej = async (sku: string, d: object) => fel(await skapaEgen("craft", sku, d, "prov", upptagen));
  assert.match(await nej("inte ok", ok), /Artikelnumret får bara/);
  assert.match(await nej("A1", { ...ok, kategori: "raket" }), /Kategorin finns inte/);
  assert.match(await nej("A1", { ...ok, farger: [] }), /minst en färg/);
  assert.match(await nej("A1", { ...ok, ytor: [] }), /Rita minst en yta/);
  assert.match(await nej("A1", { ...ok, ytor: [yta({ teknik: "gravyr", form: "fri" })] }), /Gravyr går inte att välja för mössa/);
  assert.match(await nej("A1", { ...ok, ytor: [yta({ form: "fri" })] }), /kan inte ha den formen/);
  assert.match(await nej("A1", { ...ok, ytor: [yta({ x: 0.7 })] }), /utanför produkten/);
  assert.match(await nej("A1", { ...ok, ytor: [yta({ vy: "bak" })] }), /foto bakifrån/);
  assert.match(await nej("A1", { ...ok, farger: [ok.farger[0], ok.farger[0]] }), /samma färgkod/);
  const annans = await foto("#1A1A1C", MERCH);
  assert.match(await nej("A1", { ...ok, farger: [{ namn: "Svart", hex: "#1A1A1C", foton: { fram: annans } }] }), /fotona finns inte/, "ett annat bolags foto går inte att använda");
  assert.ok(!fel(await skapaEgen("craft", "A1", ok, "prov", upptagen)));
  assert.match(await nej("a1", ok), /används redan/);
  const nwg = pocCatalog().find((p) => p.source !== "egen")!;
  assert.match(await nej(nwg.sku, ok), /används redan/, "New Waves artikelnummer går inte att ta");
});

test("en ändring blir en ny version, och det som redan är publicerat står still", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  const id = await lagg("LM-2");
  const [p0] = await egnaFor("craft");
  assert.deepEqual(await andraEgen("craft", id, p0.data, "prov"), { version: 1 }, "samma innehåll ger ingen ny version");
  const d = await design();
  const [u] = await clubProductDrafts(d, [KLUBB], ["LM-2"]);
  await upsertClubProducts([{ ...u, status: "publicerad" }]);
  const spec = readSpec(u.spec) as GarmentSpec;
  assert.equal(spec.product.baseId, `egen-${id}.1`);
  const fore = await egenProduktbild(spec, 300);
  assert.deepEqual(await andraEgen("craft", id, { ...p0.data, ytor: [yta({ y: 0.1, breddMm: 40, hojdMm: 25 })] }, "prov"), { version: 2 });
  assert.deepEqual(await egenProduktbild(spec, 300), fore, "den gamla versionen ritas likadant");
  assert.equal((readSpec((await clubProductDrafts(d, [KLUBB], ["LM-2"]))[0].spec) as GarmentSpec).product.baseId, `egen-${id}.2`);
  await andraEgen("craft", id, { ...p0.data, namn: "Vintermössa" }, "prov");
  assert.deepEqual((await query<{ version: number }>("SELECT version FROM egna_produkt_versioner WHERE produkt_id = $1 ORDER BY version", [id])).map((r) => Number(r.version)), [1, 3], "versionen som ingen använder är borta");
  assert.match(fel(await andraEgen(MERCH, id, p0.data, "prov")), /finns inte/, "ett annat bolag når den inte");
});

test("en oanvänd produkt tas bort, en använd göms", async (t) => {
  const oanvand = await lagg("LM-3");
  assert.deepEqual(await taBortEgen("craft", oanvand, "prov"), { borttagen: true });
  assert.equal(catalogProduct("LM-3"), undefined);
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  const id = await lagg("LM-4");
  assert.match(fel(await taBortEgen(MERCH, id, "prov")), /finns inte/);
  const [u] = await clubProductDrafts(await design(), [KLUBB], ["LM-4"]);
  await upsertClubProducts([{ ...u, status: "publicerad" }]);
  assert.deepEqual(await taBortEgen("craft", id, "prov"), { gomd: true, klubbprodukter: 1, ordrar: 0 });
  assert.equal(sellable("LM-4"), false, "den går inte att välja till nya klubbar");
  assert.ok(await egenProduktbild(readSpec(u.spec) as GarmentSpec, 200), "men det klubben har går att visa och tillverka");
  assert.equal(await doljEgen("craft", id, false, "prov"), true);
  assert.equal(sellable("LM-4"), true);
  // Raderingen av allt i bolaget: produkten går när klubbprodukten går, men inte när den ligger i en order.
  const [cp] = await listClubProducts({ bolag: "craft" });
  assert.deepEqual([await oanvandaEgna("craft", []), await oanvandaEgna("craft", [cp.id])], [[], [id]]);
  await query("INSERT INTO orders (id, number, club_id, customer, total_sek, status, token, company_id) VALUES ('o1', 'IS-E1', $1, '{}', 129, 'mottagen', 't', 'craft')", [KLUBB]);
  await query("INSERT INTO order_lines (id, order_id, pos, club_product_id, sku, kind, title, qty, unit_sek) VALUES ('l1', 'o1', 0, $1, 'LM-4', 'plagg', 'Mössa', 1, 129)", [cp.id]);
  assert.deepEqual([(await anvandning("LM-4")).ordrar, await oanvandaEgna("craft", [cp.id])], [1, []]);
  await query("DELETE FROM orders");
  await query("DELETE FROM club_products");
  await raderaEgna("craft", [id]);
  assert.deepEqual([(await egnaFor("craft")).length, (await query("SELECT 1 FROM egna_produkt_foton WHERE company_id = 'craft'")).length], [0, 0], "med fotona");
});

test("egna kategorier: rätt grupp i översikten, i sitt bolag, och går bara att ta bort oanvända", async () => {
  const k = await laggKategori("craft", { namn: "Muggar", grupp: "hardvaror", tekniker: ["tampong"] }, "prov");
  assert.ok("id" in k);
  assert.match(fel(await laggKategori("craft", { namn: "muggar", grupp: "hardvaror", tekniker: ["gravyr"] }, "prov")), /finns redan/);
  assert.match(fel(await laggKategori("craft", { namn: "Mössa", grupp: "mossor", tekniker: ["vavt"] }, "prov")), /finns redan/);
  await lagg("MG-1", { namn: "Frukostset", kategori: k.id, ytor: [yta({ teknik: "tampong", form: "fri" })] });
  await lagg("LH-1", { namn: "Klubbens bästa", kategori: "halsduk" });
  await assert.rejects(lagg("MG-2", { kategori: k.id, ytor: [yta({ teknik: "tampong", form: "fri" })] }, MERCH), /Kategorin finns inte/);
  assert.match(fel(await taBortKategori("craft", k.id)), /./, "kategorin används");
  // Översikten: samma grupp i listorna som i filtrets SQL, vad produkten än heter.
  for (const [sku, namn, grupp] of [["MG-1", "Frukostset", "hardvaror"], ["LH-1", "Klubbens bästa", "halsdukar"]]) {
    assert.equal(egenGrupp(sku), grupp);
    const [r] = await query<{ g: string }>(`SELECT ${kategoriSql("$1::text", "$2::text", "$3::text")} AS g`, ["plagg", namn, sku]);
    assert.equal(r.g, grupp);
  }
  const [annat] = await query<{ g: string }>(`SELECT ${kategoriSql("$1::text", "$2::text", "$3::text")} AS g`, ["plagg", "Hoodie", "120282"]);
  assert.equal(annat.g, "textil", "New Waves plagg läses ur namnet som förut");
});

test("reglerna är våra förslag tills de ändras, för alla kategorier eller en", async () => {
  assert.deepEqual(regelFor("craft", "mossa", "broderi"), REGELFORSLAG.broderi);
  const ny = { ...REGELFORSLAG.broderi, minTextMm: 4 };
  assert.deepEqual(await sparaRegel("craft", "", "broderi", ny, false, "prov"), { ok: true });
  assert.deepEqual(await sparaRegel("craft", "mossa", "broderi", { ...ny, minTextMm: 6 }, true, "prov"), { ok: true });
  assert.deepEqual([regelFor("craft", "keps", "broderi").minTextMm, regelFor("craft", "mossa", "broderi").minTextMm, regelFor(MERCH, "mossa", "broderi").minTextMm], [4, 6, REGELFORSLAG.broderi.minTextMm]);
  assert.match(fel(await sparaRegel("craft", "", "broderi", { ...ny, minLinjeMm: -1 }, false, "prov")), /mindre än 0/);
  assert.ok(fel(await sparaRegel("craft", "", "stickat", ny, false, "prov")), "stickat kontrolleras av stickmotorn");
  await aterstallRegel("craft", "mossa", "broderi");
  await aterstallRegel("craft", "", "broderi");
  assert.deepEqual(regelFor("craft", "mossa", "broderi"), REGELFORSLAG.broderi);
});

test("designen anpassas efter tekniken: måttet, färgerna och ett klart nej när det inte går att tillverka", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  const d = await design();
  await lagg("LM-5");
  const utkast = async (sku: string) => (await clubProductDrafts(d, [KLUBB], [sku]))[0];
  const vavt = await utkast("LM-5");
  const s = readSpec(vavt.spec) as GarmentSpec;
  assert.deepEqual([s.print.egen?.teknik, s.print.egen?.breddMm, s.print.egen?.hojdMm, s.review?.besked], ["vavt", 80, 50, "mått"]);
  assert.deepEqual(s.print.egen?.regel, REGELFORSLAG.vavt, "reglerna som gällde följer med produkten");
  assert.equal(arNwgProdukt({ kind: "plagg", spec: vavt.spec }), null, "skickas aldrig till New Waves API");
  // Ett för litet emblem: texten blir för låg.
  await lagg("LM-6", { ytor: [yta({ breddMm: 15, hojdMm: 10, w: 0.1, h: 0.1 })] });
  const litet = await utkast("LM-6");
  assert.equal(litet.spec && (readSpec(litet.spec) as GarmentSpec).review?.besked, "stoppad");
  assert.match((readSpec(litet.spec) as GarmentSpec).review?.skal ?? "", /mm/);
  assert.deepEqual([godkandaUtkast([vavt, litet]).ok.length, godkandaUtkast([vavt, litet]).stoppade.length], [1, 1], "det stoppade skapas inte");
  // Tekniken klarar färre färger än designen har.
  await sparaRegel("craft", "", "vavt", { ...REGELFORSLAG.vavt, maxFarger: 2 }, false, "prov");
  const tva = readSpec((await utkast("LM-5")).spec) as GarmentSpec;
  assert.equal(tva.print.egen?.regel?.maxFarger, 2);
  assert.ok((await egetUnderlag(tva)).fargerna.length <= 2);
  assert.ok((await egetUnderlag(s)).fargerna.length >= (await egetUnderlag(tva)).fargerna.length, "det som redan är skapat följer sina egna regler");
});

test("ett ändrat tryck gäller också den egna produkten, med teknikens regler, men inte när bara märket ligger på den", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubbregistret saknas");
  await lagg("LM-D", { ytor: [yta({ teknik: "dtf", form: "fri" })] });
  const d = await design();
  const gor = async (zon?: string) => {
    const [u] = await clubProductDrafts(d, [KLUBB], ["LM-D"], zon ? { zones: { "LM-D": zon as "yta-a" } } : {});
    return { u, s: readSpec(u.spec) as GarmentSpec };
  };
  const fore = await gor();
  assert.ok(!fore.s.design.delar && !fore.u.mockupUrl.includes("dl="));
  const lage = (await delarnasLage(fore.s))!;
  const rad = lage.delar.filter((x) => x.slag === "text" && x.hojdCm).sort((a, b) => b.hojdCm! - a.hojdCm!)[0];
  assert.ok(lage.liten && lage.breddCm <= 8 && rad, JSON.stringify(lage.delar));
  // Den största raden mindre: samma ändring i specifikationen, bilden och filen.
  await sparaDelar({ designId: d.id, delar: { liten: { [rad.nyckel]: { farg: "secondary", skala: 0.9 } } }, bolag: "craft", vem: "prov" });
  const efter = await gor();
  assert.deepEqual(efter.s.design.delar, { liten: { [rad.nyckel]: { farg: "secondary", skala: 0.9 } } });
  assert.ok(efter.u.mockupUrl.includes("dl=") && efter.u.mockupUrl.includes("&e="));
  const [a, b] = await Promise.all([egetUnderlag(fore.s), egetUnderlag(efter.s)]);
  assert.notEqual(a.svg, b.svg);
  // För liten för tekniken: produkten stoppas, och stoppet går inte att häva utan rättas i trycket.
  const gammal = regelFor("craft", "mossa", "dtf");
  await sparaRegel("craft", "", "dtf", { ...gammal, minTextMm: Math.min(9, rad.hojdCm! * 10 - 0.2) }, false, "prov");
  await sparaDelar({ designId: d.id, delar: { liten: { [rad.nyckel]: { skala: 0.3 } } }, bolag: "craft", vem: "prov" });
  const stopp = await gor();
  assert.equal(stopp.s.review?.besked, "stoppad");
  assert.ok(stopp.s.review?.tryckdel && stopp.s.review.regel && stopp.s.review.egen, JSON.stringify(stopp.s.review));
  assert.equal(godkandaUtkast([stopp.u]).ok.length, 0);
  // Bara klubbmärket: designens tryck finns inte på produkten.
  const marke = await gor("yta-a-m");
  assert.ok(!marke.s.design.delar && marke.s.review?.egen?.marke && !marke.u.mockupUrl.includes("dl="));
  assert.equal(await delarnasLage(marke.s), null);
  await aterstallRegel("craft", "", "dtf");
});

test("inläst försäljning hittar en egen produkt som ingen klubb har än, bara i sitt bolag", async () => {
  await lagg("LM-F");
  const [eget, andras] = await Promise.all([artikelregister("craft"), artikelregister(MERCH)]);
  assert.equal(hittaArtikel(eget, "lm-f")?.namn, "Lagermössa");
  assert.equal(hittaArtikel(andras, "lm-f"), null);
});

test("en stickad halsduk som egen produkt stickas som klubbhalsduken, med sitt eget namn och pris", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  await lagg("SH-1", { namn: "Supporterhalsduk", kategori: "stickad-halsduk", prisKr: 249, farger: [], ytor: [] });
  assert.equal(catalogProduct("SH-1")?.kind, "halsduk");
  const [u] = await clubProductDrafts(await design(), [KLUBB], ["SH-1"]);
  assert.deepEqual([u.kind, u.title.endsWith(" Supporterhalsduk"), u.priceSek, readSpec(u.spec)?.kind], ["halsduk", true, 249, "halsduk"]);
  assert.equal(egenGrupp("SH-1"), "halsdukar");
});

/** Produkten på en rad i en order hos bolaget, med jobbet hos tryckeriet. */
async function iOrder(sku: string, companyId = "craft") {
  const [u] = await clubProductDrafts(await design(companyId), [KLUBB], [sku]);
  await upsertClubProducts([{ ...u, status: "publicerad" }]);
  const cp = (await listClubProducts({ bolag: companyId })).find((p) => p.sku === sku)!;
  await query("INSERT INTO orders (id, number, club_id, customer, total_sek, status, token, company_id) VALUES ($1, $1, $2, '{}', 129, 'mottagen', 't', $3)", [`o-${sku}`, KLUBB, companyId]);
  await query("INSERT INTO order_lines (id, order_id, pos, club_product_id, sku, kind, title, size, qty, unit_sek) VALUES ($1, $2, 0, $3, $4, 'plagg', $5, 'One size', 2, 129)", [`l-${sku}`, `o-${sku}`, cp.id, sku, cp.title]);
  await query("INSERT INTO production_jobs (id, order_id, producer, line_ids) VALUES ($1, $2, 'tryckeri', $3)", [`j-${sku}`, `o-${sku}`, [`l-${sku}`]]);
  return cp;
}
const get = (cookie: string, url = "http://localhost/x") => new Request(url, { headers: { cookie } });

test("filerna efter tekniken: emblemet i exakt mått med färglista, gravyren enfärgad, transfern som PDF", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  await lagg("LM-7");
  await lagg("FL-7", { namn: "Stålflaska", kategori: "hardvara", storlekar: ["500 ml"], ytor: [yta({ teknik: "gravyr", form: "fri", breddMm: 50, hojdMm: 60 })] });
  await lagg("TB-7", { namn: "Tygväska", kategori: "textil", ytor: [yta({ teknik: "dtf", form: "fri", breddMm: 200, hojdMm: 200 })] });
  const kaka = await inloggadSom("admin");
  const zip = async (sku: string) => {
    const cp = await iOrder(sku);
    const r = await hamtaUnderlag(get(kaka), { params: Promise.resolve({ id: cp.id }) });
    assert.equal(r.status, 200);
    const z = await JSZip.loadAsync(Buffer.from(await r.arrayBuffer()));
    const lasa = async (re: RegExp) => z.file(re)[0]?.async("nodebuffer");
    return { namn: Object.keys(z.files), lasa };
  };
  const vavt = await zip("LM-7");
  const svg = String(await vavt.lasa(/emblem\.svg$/));
  assert.match(svg, /width="80mm" height="50mm"/, "exakt mått");
  assert.ok(!/<image|<text/.test(svg), "ren vektor utan bilder och typsnitt");
  const farger = String(await vavt.lasa(/farger\.csv$/));
  const hexar = [...farger.matchAll(/#[0-9A-F]{6}/g)].map((m) => m[0]);
  assert.ok(hexar.length > 1 && hexar.length <= REGELFORSLAG.vavt.maxFarger && /PMS|Vit|Svart/.test(farger));
  assert.deepEqual([...new Set([...svg.matchAll(/fill="(#[0-9A-F]{6})"/g)].map((m) => m[1]))].sort(), [...hexar].sort(), "färglistan är färgerna i filen");
  assert.ok(vavt.namn.some((n) => n.endsWith("-emblem.pdf")) && vavt.namn.some((n) => n.endsWith("-placering.pdf")) && vavt.namn.includes("produktbild.jpg"));
  assert.ok(!vavt.namn.some((n) => /\.dst$/i.test(n)), "ingen broderimaskinfil utlovas");
  const gravyr = await zip("FL-7");
  assert.deepEqual([...new Set([...String(await gravyr.lasa(/gravyr\.svg$/)).matchAll(/fill="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]))], ["#000000"], "en färg: svart graveras");
  assert.ok(!gravyr.namn.some((n) => n.endsWith(".csv")));
  const dtf = await zip("TB-7");
  assert.ok(dtf.namn.some((n) => /tryck\.pdf$/.test(n)), dtf.namn.join(", "));
});

test("produktionsfilerna i ordern: bara personalen i orderns bolag", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  await lagg("LM-8");
  const cp = await iOrder("LM-8");
  const fil = (kaka: string, namn = "arbetsorder.txt", order = "o-LM-8") => hamtaOrderfil(get(kaka, `http://localhost/x?jobb=j-LM-8&namn=${encodeURIComponent(namn)}`), { params: Promise.resolve({ id: order }) });
  const admin = await inloggadSom("admin");
  const ok = await fil(admin);
  assert.equal(ok.status, 200);
  const text = await ok.text();
  assert.match(text, /Egen produkt: Lagermössa, svart/);
  assert.match(text, /Vävt emblem, fram, 80 × 50 mm/);
  const namn = text.match(/01-\S+-emblem\.svg/)![0];
  assert.equal((await fil(admin, namn)).headers.get("content-type"), "image/svg+xml");
  assert.equal((await fil(admin, "finns-inte.pdf")).status, 404);
  assert.equal((await fil("")).status, 401);
  const underlag = (kaka: string) => hamtaUnderlag(get(kaka), { params: Promise.resolve({ id: cp.id }) });
  const annan = await inloggadSom("admin", MERCH);
  assert.deepEqual([(await fil(annan)).status, (await underlag(annan)).status], [404, 404], "ett annat bolag");
  for (const roll of ["saljare", "partner", "klubb"] as Roll[]) {
    const kaka = await inloggadSom(roll, "craft", [KLUBB]);
    assert.ok([401, 403].includes((await fil(kaka)).status), roll);
    assert.equal((await underlag(kaka)).status, 403, roll);
  }
  assert.equal((await underlag("")).status, 401);
});

test("fotona: bara en administratör laddar upp, och ett annat bolag ser dem inte", async () => {
  const skicka = async (kaka: string, data: Buffer) => {
    const f = new FormData();
    f.set("fil", new File([new Uint8Array(data)], "foto.jpg", { type: "image/jpeg" }));
    return laddaUppFoto(new Request("http://localhost/x", { method: "POST", headers: { cookie: kaka }, body: f }));
  };
  const jpg = await bild("#B3202C");
  for (const roll of ["designer", "granskare", "saljare", "partner"] as Roll[]) assert.equal((await skicka(await inloggadSom(roll), jpg)).status, 403, roll);
  assert.equal((await skicka("", jpg)).status, 401);
  const admin = await inloggadSom("admin");
  assert.equal((await skicka(admin, Buffer.from("inte en bild"))).status, 422);
  const r = await skicka(admin, jpg);
  assert.equal(r.status, 200);
  const { foto: f } = (await r.json()) as { foto: EgetFoto };
  assert.ok(Math.abs(f.ruta.w / f.ruta.h - 400 / 600) < 0.03, "produktens ruta mäts i fotot");
  const se = async (kaka: string) => (await hamtaFoto(get(kaka), { params: Promise.resolve({ id: f.id }) })).status;
  assert.deepEqual([await se(admin), await se(await inloggadSom("designer")), await se(await inloggadSom("admin", MERCH)), await se("")], [200, 200, 404, 401]);
});

test("ett annat bolag kan inte publicera produkten, och en dold går inte att publicera", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  const id = await lagg("LM-9");
  const pub = async (bolag: string, d: { id: string }) =>
    publicera(new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json", cookie: await inloggadSom("admin", bolag) }, body: JSON.stringify({ clubIds: [KLUBB], skus: ["LM-9"] }) }), { params: Promise.resolve({ id: d.id }) });
  assert.equal((await pub(MERCH, await design(MERCH))).status, 403);
  const d = await design();
  const r = await pub("craft", d);
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual((await listClubProducts({ bolag: "craft" })).map((p) => [p.sku, p.status, p.priceSek]), [["LM-9", "publicerad", 129]]);
  await doljEgen("craft", id, true, "prov");
  assert.equal((await pub("craft", d)).status, 400);
});

test("bildmallarna: en per färg och yta, i bolaget, och böjda ytor ritas", async () => {
  await lagg("LM-10", { ytor: [yta({ rundad: true }), yta({ id: "yta-b", namn: "Sidan", x: 0.1, w: 0.2, breddMm: 40 })] });
  assert.deepEqual(await importeraEgna("craft", "prov"), { nya: 2, hoppade: 0 });
  assert.deepEqual(await importeraEgna("craft", "prov"), { nya: 0, hoppade: 2 }, "en gång till ger inga dubbletter");
  assert.deepEqual(await importeraEgna(MERCH, "prov"), { nya: 0, hoppade: 0 });
  const [m] = await listaMallar("craft");
  const y = m.ytor[0];
  assert.deepEqual(tillMotor(franMotor(y, 900, 900), 900, 900).egen, y.egen, "kopplingen följer med när mallen redigeras");
  // En böjd yta: motivet syns i fotot.
  const motiv = await sharp({ create: { width: 200, height: 120, channels: 4, background: "#FF0000" } }).png().toBuffer();
  const bojd: Yta = { id: "a", etikett: "A", yta: { cx: 0.5, cy: 0.5, w: 0.3, h: 0.2, bend: 60 }, metod: "tryck", mork: false, mjuk: false, motiv: "wordmark" };
  const { png } = await rendera(await bild("#FFFFFF"), [bojd], { a: motiv });
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * 3;
  assert.ok(data[i] > 150 && data[i + 1] < 90, `mitten är röd, inte ${data[i]},${data[i + 1]},${data[i + 2]}`);
});

test("mallens märke är det som registret har godkänt, som i produktionsfilen", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  const rensa = async () => {
    await query("TRUNCATE club_registry, club_registry_log, register_meta, club_marks, club_profile_versions CASCADE");
    glomProfiler();
  };
  t.after(rensa);
  await rensa();
  await lagg("LM-11", { ytor: [yta({ motiv: "marke", form: "fri", teknik: "dtf", x: 0.2, y: 0.3, w: 0.5, h: 0.5, breddMm: 80, hojdMm: 80 })] });
  await importeraEgna("craft", "prov");
  const [m] = await listaMallar("craft");
  const rosa = async () => {
    const png = (await egetMotiv(m, m.ytor[0], KLUBB, undefined))!.png;
    const { data } = await sharp(png).resize(100, 100, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && data[i] > 190 && data[i + 1] < 80 && data[i + 2] > 100 && data[i + 2] < 180) n++;
    return n;
  };
  assert.equal(await rosa(), 0);
  await synkaRegister({ tvinga: true });
  await sparaKlubb(KLUBB, { farger: ["#E0218A", "#111111"] }, "johan");
  await laggMarke(KLUBB, Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><circle cx="100" cy="100" r="95" fill="#E0218A"/><circle cx="100" cy="100" r="30" fill="#FFFFFF"/></svg>`), "image/svg+xml", { userId: "johan", ratt: true });
  await godkannKlubb(KLUBB, "sara");
  const n = await rosa();
  assert.ok(n > 1000, `det nya märket, inte registrets gamla: ${n} rosa bildpunkter`);
});

test("bildmodellen får veta vad en mössa är, och New Waves plagg beskrivs som förut", async () => {
  await lagg("LM-11");
  assert.match(egenIFoto("LM-11")?.ord ?? "", /beanie|hat/i);
  assert.equal(egenIFoto("120282"), null);
});

test("exporten av allt i bolaget har med de egna produkterna, och raderingen räknar dem", async () => {
  await lagg("LM-12", {}, MERCH);
  await lagg("LM-13");
  const start = await startaExport(MERCH, null, { id: null, namn: "Mia" });
  try {
    await vantaExporter();
    const e = (await exporten(start.id, MERCH))!;
    assert.equal(e.status, "klar");
    const filer = new Map<string, Buffer>();
    for (const d of e.delar) {
      const zip = await JSZip.loadAsync(await readFile((await exportDel(start.id, MERCH, d.nr))!.fil));
      for (const [namn, f] of Object.entries(zip.files)) if (namn.startsWith("egna-produkter/") && !f.dir) filer.set(namn, await f.async("nodebuffer"));
    }
    const lista = JSON.parse(String(filer.get("egna-produkter/egna-produkter.json"))) as { produkter: { artikel: string }[] };
    assert.deepEqual(lista.produkter.map((p) => p.artikel), ["LM-12"], "bara bolagets egna");
    assert.equal(filer.size, 2, "med fotot");
  } finally {
    await taBortExport(start.id, MERCH);
  }
  assert.equal((await raderingsplan(MERCH, { typ: "allt" })).allt?.egna, 1);
  await query("DELETE FROM egna_produkter WHERE company_id = $1", [MERCH]);
  assert.equal((await raderingsplan(MERCH, { typ: "allt" })).allt?.egna, undefined);
});
