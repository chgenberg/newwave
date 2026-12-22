import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import sharp from "sharp";
import { GET as hamtaUnderlag } from "@/app/api/v1/craft/egna/underlag/[id]/route";
import { GET as mockup } from "@/app/api/v1/craft/mockup/route";
import { publishedClubProducts } from "@/components/poc/shop/data";
import { orderExcel } from "@/lib/b2b/excel";
import { korFlodet, skickaOrder, tillFlodet } from "@/lib/b2b/flode";
import { B2bError, bekrafta, hamtaOrder, klubbarMedSortiment, type OrderRad, sammanstall, sattPris, sortiment, sparaUtkast } from "@/lib/b2b/order";
import { baraEgna } from "@/lib/b2b/plagg";
import { sparaFoto } from "@/lib/egna/foto";
import { andraEgen, doljEgen, egnaFor, laddaEgna, regelFor, skapaEgen, sparaRegel } from "@/lib/egna/lager";
import { REGELFORSLAG } from "@/lib/egna/typer";
import { kanalensFlode, kanalLagen } from "@/lib/koppling/flode";
import { skapaKanal } from "@/lib/koppling/kanaler";
import type { Roll } from "@/lib/konto/roller";
import { shopOversikt } from "@/lib/oversikt/shoppar";
import { clubProductDrafts, egetUnderlag, type GarmentSpec, pocClub, readSpec } from "@/lib/poc/build";
import { catalogProduct, pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** De egna produkterna när de säljs (krav U1 2, U2 5.1–5.3): vad som händer när en döljs, New Waves orderflöde, priset och vem som ser bilden. */

createRequire(import.meta.url)("playwright-core");
const KLUBB = "aik-friidrott";
const MERCH = "merch-mechanics";
const TOMMER = "TRUNCATE designs, club_products, orders, order_lines, egna_produkter, egna_produkt_versioner, egna_produkt_foton, produktkategorier, teknikregler, b2b_orders, b2b_order_lines, b2b_settings, b2b_prices, b2b_order_events, kanaler, nwg_styles CASCADE";
const LEVERANS = { namn: "AIK Friidrott", adress: "Solnavägen 1", postnr: "171 45", ort: "Solna" };

const bild = () =>
  sharp({ create: { width: 900, height: 900, channels: 3, background: "#FFFFFF" } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect x="250" y="150" width="400" height="600" rx="40" fill="#1A1A1C"/></svg>`) }])
    .jpeg({ quality: 95 })
    .toBuffer();
const yta = (o: object = {}) => ({ id: "yta-a", namn: "Fram", vy: "fram", x: 0.2, y: 0.4, w: 0.6, h: 0.25, breddMm: 80, hojdMm: 50, teknik: "vavt", motiv: "bada", form: "rektangel", ...o });
/** En egen produkt i bolaget. */
async function lagg(sku: string, o: object = {}, bolag = "craft"): Promise<string> {
  const f = await sparaFoto(bolag, await bild(), "prov");
  if ("fel" in f) throw new Error(f.fel);
  const r = await skapaEgen(bolag, sku, { namn: "Lagermössa", kategori: "mossa", prisKr: 129, storlekar: ["One size"], farger: [{ namn: "Svart", hex: "#1A1A1C", foton: { fram: f } }], ytor: [yta()], ...o }, "prov", (s) => Boolean(catalogProduct(s)));
  if ("fel" in r) throw new Error(r.fel);
  return r.id;
}
const design = (companyId = "craft") => insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId });
/** Produkten publicerad hos klubben. */
async function hosKlubben(sku: string, companyId = "craft") {
  const [u] = await clubProductDrafts(await design(companyId), [KLUBB], [sku]);
  return (await upsertClubProducts([{ ...u, status: "publicerad" }]))[0];
}
/** Ett plagg från New Wave hos samma klubb, utan pris. */
async function nwPlagg() {
  const d = await design();
  const spec = { v: 1, kind: "plagg", club: { id: KLUBB, name: "AIK Friidrott", colors: ["#111111"], logo: "" }, product: { sku: "craft-hoodie", name: "Hoodie", baseId: "p004", garment: "#111111" }, color: { hex: "#111111", name: "Svart" }, print: { zone: "brost", method: "screentryck", sizeCm: 22 }, design: { id: d.id, name: "Kapseln", type: "ordmall" } };
  return (await upsertClubProducts([{ designId: d.id, clubId: KLUBB, sku: "craft-hoodie", kind: "plagg", title: "Hoodie", priceSek: 500, mockupUrl: "", spec, status: "publicerad" }]))[0];
}
const utkast = (rader: OrderRad[]) => sparaUtkast({ companyId: "craft", clubId: KLUBB, kanal: "personal", anvandare: "u1", rader, leverans: LEVERANS }).then((r) => r.order);
const finns = async () => Boolean(await pocClub(KLUBB));

before(async () => {
  await testdatabas();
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
  delete process.env.NWG_B2B_URL;
  delete process.env.NWG_B2B_KEY;
  await query(TOMMER);
  await stang();
});

test("en dold produkt säljs inte någonstans, men det som är beställt står kvar, och allt är tillbaka när den visas", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const id = await lagg("LM-20");
  const cp = await hosKlubben("LM-20");
  const kvar = await hosKlubben((await lagg("LM-21"), "LM-21"));
  const { kanal } = await skapaKanal("craft", "flode", { namn: "Webbshoppen", alla: true }, "prov");
  const o = await utkast([{ clubProductId: cp.id, size: "One size", qty: 10 }]);
  const lagen = async () => {
    const [shop, sort, klubbar, flode, oversikt, kanaler] = await Promise.all([publishedClubProducts(KLUBB), sortiment("craft", KLUBB), klubbarMedSortiment("craft"), kanalensFlode(kanal, "http://x"), shopOversikt({ bolag: "craft" }), kanalLagen("craft", [kanal])]);
    return {
      shop: shop.some((p) => p.sku === "LM-20"),
      bestallning: sort.some((p) => p.sku === "LM-20"),
      klubbensAntal: klubbar[0]?.produkter,
      flode: flode.products.find((p) => p.sku === "LM-20")?.status,
      oversikt: oversikt.rader.find((r) => r.sku === "LM-20")?.lage,
      iKanalen: kanaler[kanal.id].produkter,
    };
  };
  const synlig = { shop: true, bestallning: true, klubbensAntal: 2, flode: "active", oversikt: "publicerad", iKanalen: 2 };
  assert.deepEqual(await lagen(), synlig);
  assert.ok(await doljEgen("craft", id, true, "prov"));
  assert.deepEqual(await lagen(), { shop: false, bestallning: false, klubbensAntal: 1, flode: "draft", oversikt: "avpublicerad", iKanalen: 1 });
  assert.deepEqual((await kanalensFlode(kanal, "http://x")).products.find((p) => p.sku === "LM-20")?.problems, ["Produkten säljs inte längre"]);
  // Utkastet kan inte bekräftas, men en order som redan är lagd finns kvar med sina rader och filer.
  assert.match((await sammanstall("craft", KLUBB, [{ clubProductId: cp.id, size: "One size", qty: 10 }])).fel.join(" "), /finns inte i klubbens sortiment/);
  await assert.rejects(bekrafta(o.id, "craft", "u1"), B2bError);
  assert.equal((await hamtaOrder(o.id, "craft"))?.rader.length, 1);
  assert.equal((await hamtaUnderlag(new Request("http://localhost/x", { headers: { cookie: await inloggadSom("admin") } }), { params: Promise.resolve({ id: cp.id }) })).status, 200);
  assert.ok(await doljEgen("craft", id, false, "prov"));
  assert.deepEqual(await lagen(), synlig);
  assert.equal((await bekrafta(o.id, "craft", "u1")).status, "bekraftad");
  assert.ok(kvar);
});

test("New Waves orderflöde får aldrig en egen produkt: raderna lämnas ute, och en order med bara egna skickas inte", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  await lagg("LM-22");
  await lagg("SH-22", { namn: "Supporterhalsduk", kategori: "stickad-halsduk", prisKr: 249, farger: [], ytor: [] });
  const [mossa, halsduk, hoodie] = [await hosKlubben("LM-22"), await hosKlubben("SH-22"), await nwPlagg()];
  const rader = (...p: { id: string }[]) => p.map((x) => ({ clubProductId: x.id, size: x.id === hoodie.id ? "M" : "One size", qty: 10 }));
  const bara = await utkast(rader(mossa, halsduk));
  const blandad = await utkast(rader(mossa, hoodie));
  const vanlig = await utkast(rader(hoodie));
  for (const o of [bara, blandad, vanlig]) await bekrafta(o.id, "craft", "u1", { godtaBrist: true });
  const las = async (id: string) => (await hamtaOrder(id, "craft"))!;
  assert.deepEqual((await las(bara.id)).rader.map((r) => r.plagg.egen), [true, true], "också den stickade halsduken är märkt");
  assert.deepEqual([baraEgna(await las(bara.id)), baraEgna(await las(blandad.id)), baraEgna(await las(vanlig.id))], [true, false, false]);
  const ut = tillFlodet(await las(blandad.id));
  assert.deepEqual([ut.lines.map((l) => l.sku), ut.ownProductLines], [["craft-hoodie"], 1]);
  const hoodiens = (await las(blandad.id)).rader.find((r) => r.sku === "craft-hoodie")!;
  assert.equal(ut.totals.netSek, hoodiens.pris! * 10, "summan är raderna som skickas");
  const helt = tillFlodet(await las(vanlig.id));
  assert.ok(!("ownProductLines" in helt), "utan egna produkter ser ordern ut som förut");
  assert.equal(helt.totals.netSek, (await las(vanlig.id)).netto);
  process.env.NWG_B2B_URL = "https://exempel.se/order";
  process.env.NWG_B2B_KEY = "prov";
  const skickat: string[] = [];
  const svara = (async (_u: unknown, init: RequestInit) => (skickat.push(String(init.body)), new Response("{}", { status: 201 }))) as unknown as typeof fetch;
  const nej = await skickaOrder(bara.id, "craft", svara);
  assert.equal(nej.status, "vantar");
  assert.match(nej.text ?? "", /bara egna produkter/);
  assert.deepEqual(await korFlodet(svara), { skickade: 2, avvikelser: 0, vantar: 0 }, "den egna ordern ligger inte i kön");
  assert.ok(skickat.length === 2 && !skickat.some((s) => /LM-22|SH-22/.test(s)));
  assert.equal((await las(bara.id)).status, "bekraftad", "personalen sätter läget när den är lämnad till produktion");
  const priset = async (ids: { id: string }[]) => {
    const bok = new ExcelJS.Workbook();
    await bok.xlsx.load((await orderExcel(await Promise.all(ids.map((o) => las(o.id))), { priser: true })) as unknown as ArrayBuffer);
    const ark = bok.getWorksheet("Rader")!;
    const kolumn = (ark.getRow(1).values as unknown[]).indexOf("Egen produkt");
    return kolumn < 0 ? null : [...Array(ark.rowCount - 1).keys()].map((i) => ark.getRow(i + 2).getCell(kolumn).value);
  };
  assert.deepEqual([(await priset([blandad]))?.sort(), await priset([vanlig])], [["Ja", null].sort(), null], "Excel märker raderna, och ser annars ut som förut");
});

test("en egen stickad halsduk ger sina stickfiler i beställningen", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  await lagg("SH-23", { namn: "Supporterhalsduk", kategori: "stickad-halsduk", prisKr: 249, farger: [], ytor: [] });
  const cp = await hosKlubben("SH-23");
  const hamta = async (kaka: string) => hamtaUnderlag(new Request("http://localhost/x", { headers: { cookie: kaka } }), { params: Promise.resolve({ id: cp.id }) });
  const r = await hamta(await inloggadSom("admin"));
  assert.equal(r.status, 200);
  const namn = Object.keys((await JSZip.loadAsync(Buffer.from(await r.arrayBuffer()))).files);
  assert.ok(namn.some((n) => /\.bmp$/.test(n)), namn.join(", "));
  assert.equal((await hamta(await inloggadSom("admin", MERCH))).status, 404);
});

test("bilden av en egen produkt syns bara i sitt bolag, och för klubben när den är publicerad", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  await lagg("LM-24");
  const cp = await hosKlubben("LM-24");
  // New Waves miljö: utanför den räcker demobutikernas lösenord för det som är publicerat, som för andra bilder.
  const forut = process.env.NWG_MILJO;
  process.env.NWG_MILJO = "1";
  t.after(() => (forut === undefined ? delete process.env.NWG_MILJO : (process.env.NWG_MILJO = forut)));
  const se = async (kaka: string) => (await mockup(new Request(`http://localhost:3000${cp.mockupUrl}`, { headers: { cookie: kaka } }))).status;
  assert.equal(await se(await inloggadSom("admin")), 200);
  assert.equal(await se(await inloggadSom("admin", MERCH)), 404, "ett annat bolags personal");
  assert.equal(await se(""), 404, "utan inloggning");
  assert.equal(await se(await inloggadSom("klubb", "craft", [KLUBB])), 200, "klubben ser sin publicerade produkt");
  assert.equal(await se(await inloggadSom("partner" as Roll, "craft", ["en-annan-klubb"])), 404, "en partner utan klubben");
  await query("UPDATE club_products SET status = 'utkast' WHERE id = $1", [cp.id]);
  assert.equal(await se(await inloggadSom("klubb", "craft", [KLUBB])), 404, "inte innan den är publicerad");
  assert.equal(await se(await inloggadSom("designer")), 200);
  // Motivet som det ligger i produktionsfilen: samma behörighet, och bara för en egen produkt.
  const motivet = async (kaka: string, adress = cp.mockupUrl) => mockup(new Request(`http://localhost:3000${adress}&motiv=1`, { headers: { cookie: kaka } }));
  const svar = await motivet(await inloggadSom("admin"));
  assert.equal(svar.status, 200);
  const { width, height } = await sharp(Buffer.from(await svar.arrayBuffer())).metadata();
  assert.deepEqual([width, height], [800, 800]);
  assert.equal((await motivet(await inloggadSom("admin", MERCH))).status, 404);
  assert.equal((await motivet(await inloggadSom("admin"), `/api/v1/craft/mockup?t=kapsel&c=${KLUBB}&p=3410010&g=FFFFFF&s=800`)).status, 400);
});

test("priset: en egen produkt utan pris får det när det sätts, och ett pris som finns rörs inte", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const id = await lagg("LM-25", { prisKr: undefined });
  const cp = await hosKlubben("LM-25");
  assert.equal(cp.priceSek, 0);
  const s = await sammanstall("craft", KLUBB, [{ clubProductId: cp.id, size: "One size", qty: 1 }]);
  assert.ok(s.prisSaknas);
  assert.ok(s.varningar.some((v) => /egna produkter/.test(v)) && !s.varningar.some((v) => /New Wave/.test(v)), "New Wave sätter inget pris på den");
  const { data } = (await egnaFor("craft"))[0];
  await andraEgen("craft", id, { ...data, prisKr: 150 }, "prov");
  const pris = async () => Number((await query<{ price_sek: string }>("SELECT price_sek FROM club_products WHERE id = $1", [cp.id]))[0].price_sek);
  assert.equal(await pris(), 150);
  await andraEgen("craft", id, { ...data, prisKr: 200 }, "prov");
  assert.equal(await pris(), 150, "det som är publicerat med ett pris står kvar");
  await sattPris("craft", "LM-25", 99, 5);
  assert.equal((await sortiment("craft", KLUBB))[0].pris, 99, "bolagets prislista gäller som för andra artiklar");
});

test("reglerna följer tekniken: gravyren är alltid enfärgad, och ett vävt emblem har minst två färger", async (t) => {
  assert.deepEqual(await sparaRegel("craft", "", "gravyr", { ...REGELFORSLAG.gravyr, enfargat: false, maxFarger: 4 }, false, "prov"), { ok: true });
  assert.deepEqual([regelFor("craft", "hardvara", "gravyr").enfargat, regelFor("craft", "hardvara", "gravyr").maxFarger], [true, 1]);
  for (const o of [{ maxFarger: 1 }, { enfargat: true }]) {
    const r = await sparaRegel("craft", "", "vavt", { ...REGELFORSLAG.vavt, ...o }, false, "prov");
    assert.match("fel" in r ? r.fel : "", /minst två färger/);
  }
  if (!(await finns())) return t.skip("klubben finns inte här");
  // Broderi i en färg: ingen lapp, och det står i beskedet.
  await sparaRegel("craft", "", "broderi", { ...REGELFORSLAG.broderi, maxFarger: 1, minTextMm: 1, minLinjeMm: 0.2 }, false, "prov");
  await lagg("LM-26", { ytor: [yta({ teknik: "broderi", form: "rund", breddMm: 120, hojdMm: 75 })] });
  const [u] = await clubProductDrafts(await design(), [KLUBB], ["LM-26"]);
  const spec = readSpec(u.spec) as GarmentSpec;
  assert.ok(spec.print.egen?.anpassat?.some((x) => /Utan lapp/.test(x)));
  const under = await egetUnderlag(spec);
  assert.deepEqual([under.lapp, under.fargerna.length], [undefined, 1]);
});

test("utan egna produkter är prislistan, katalogen och ordern som förut", async () => {
  assert.ok(!pocCatalog().some((p) => p.source === "egen"));
  const v = await nwPlagg();
  const s = await sortiment("craft", KLUBB);
  assert.deepEqual(s.map((p) => [p.clubProductId, "egen" in p]), [[v.id, false]]);
});
