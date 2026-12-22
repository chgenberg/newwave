import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { publishedClubProduct } from "@/components/poc/shop/data";
import { intersportClub } from "@/lib/intersport";
import { clubProductDrafts, godkandaUtkast } from "@/lib/poc/build";
import { pocCatalog, SCARF_SKU } from "@/lib/poc/catalog";
import { type ContentDraft, createDrafts, draftNewsletter, listDrafts, omskrivning } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { byggKlubbmejl } from "@/lib/poc/klubbmejl";
import { MARKNING_STANDARD, paSpraket } from "@/lib/ai/lage";
import { MEJLTEXTER } from "@/lib/poc/klubbmejlTexter";
import { gammalt } from "@/lib/poc/gammalt";
import { insertDesign, setClubProducts, upsertClubProducts } from "@/lib/poc/store";
import { godkannKlubb, laggTillKlubb } from "@/lib/register/klubbar";
import { laggMarke } from "@/lib/register/marke";
import { glomProfiler } from "@/lib/register/profil";
import { stang, testdatabas } from "./hjalp";

/**
 * En tysk klubb hela vägen (New Waves krav U2 2.4 och 4.x): landet sätts i registret och styr sedan texterna,
 * nyhetsbrevet, mejlet med dess ram, produktnamnen och priset i euro. Klubben är påhittad.
 */

process.env.NWG_GRANSKA = "0";
process.env.KLUBBFOTON = "0";
createRequire(import.meta.url)("playwright-core");

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, club_registry, club_registry_log, register_meta, club_marks, poc_content_drafts CASCADE").catch(async () => {
    await query("TRUNCATE designs, club_products, club_registry, club_registry_log, register_meta, club_marks CASCADE");
  });
  glomProfiler();
});
after(stang);

const SKOLD = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240"><path d="M10 10H190V130C190 190 140 220 100 235C60 220 10 190 10 130Z" fill="#1B4F9C"/></svg>`);
const JA = { userId: "elin", ratt: true };
/** Svenska ord som inte får stå i något som går till en tysk klubb. "Klubb" i en adress räknas inte. */
const SVENSKA = /\b(och|eller|ligger|bilagor|bilderna|Färdigt|Kopiera|klubbkollektion(en)?|Klubbshoppen|klubbshop(pen)?|[Hh]alsduk|Till|Vill ni|Trycks|varje|köp|butik|kr|SEK|plagget|Hälsningar|Hej)\b/;
const utanAdresser = (s: string) => s.replace(/https?:\/\/\S+|\/intersport\/\S+|src="[^"]*"|href="[^"]*"/g, "");

async function klubbMedProdukter(land: "SE" | "DE", namn: string) {
  const k = await laggTillKlubb({ namn, land, farger: ["#1B4F9C", "#F2C230"], sport: land === "DE" ? "Fußball" : "Fotboll" }, "elin", "manuell", undefined, "craft");
  assert.equal("fel" in (await laggMarke(k.id, SKOLD, "image/svg+xml", JA)), false);
  assert.equal(await godkannKlubb(k.id, "elin"), true);
  const design = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const tee = pocCatalog().find((c) => c.kind === "plagg")!.sku;
  const { ok } = godkandaUtkast(await clubProductDrafts(design, [k.id], [tee, SCARF_SKU]));
  const sparade = await upsertClubProducts(ok.map((d) => ({ ...d, status: "publicerad" as const })));
  return { k, design, halsduk: sparade.find((p) => p.sku === SCARF_SKU), tee: sparade.find((p) => p.sku === tee) };
}
const JULEN = { id: "jul", label: "Jul", hook: "Julklappen från klubben", line: "Den blir uppskattad.", nature: "vinter" } as unknown as ContentDraft["season"];

test("en tysk klubb får texter, nyhetsbrev och mejl på tyska, med pris i euro", async (t) => {
  const { k, design, halsduk, tee } = await klubbMedProdukter("DE", "SV Beispielstadt");
  if (!halsduk || !tee) return t.skip("katalogen saknar halsduken eller plagget");
  // Klubbshoppen som QR-koden, mejlet och nyhetsbrevet länkar till finns också för en tillagd klubb.
  const shop = await intersportClub(k.id);
  assert.deepEqual([shop?.name, shop?.color], ["SV Beispielstadt", "#1B4F9C"]);
  assert.match(shop!.logo, new RegExp(k.id));
  assert.equal(await intersportClub("de-finns-inte-000000"), null);
  // Utan europris visas inget pris alls: kronorna räknas inte om och skrivs inte ut.
  assert.deepEqual([(await publishedClubProduct(k.id, halsduk.id))!.pris, (await publishedClubProduct(k.id, halsduk.id))!.kop], ["", false]);
  await setClubProducts({ ids: [halsduk.id], bolag: "craft" }, { priceEur: 24.9 });
  assert.deepEqual([(await publishedClubProduct(k.id, halsduk.id))!.pris, (await publishedClubProduct(k.id, halsduk.id))!.kop], ["24,90 €", false]);

  await createDrafts(design.id, [k.id], { origin: "https://exempel.se", season: JULEN });
  const [d] = await listDrafts({ bolag: "craft", designId: design.id });
  assert.equal(d.products.find((p) => p.id === halsduk.id)!.name, "Strickschal");
  assert.deepEqual(d.products.map((p) => p.title), ["SV Beispielstadt T-Shirt", "SV Beispielstadt Strickschal"]);
  assert.equal(d.products.find((p) => p.id === halsduk.id)!.priceSek, 24.9);
  assert.match(d.texts.newsletter.body, /Strickschal \(24,90 €\)/);

  const brev = await draftNewsletter(d);
  assert.match(brev, /<html lang="de">/);
  assert.match(brev, /Vereinskollektion – neu im Vereinsshop/);
  assert.match(brev, />24,90 €</);
  // Knappen har klubbens ljusa färg – men aldrig vitt på det vita brevet.
  assert.match(brev, /background:#F2C230;color:#111111;[^"]*">Zum Vereinsshop</);
  const vit = await laggTillKlubb({ namn: "Blau-Weiß Beispiel", land: "DE", farger: ["#1B4F9C", "#FFFFFF"] }, "elin");
  await godkannKlubb(vit.id, "elin");
  assert.match(await draftNewsletter({ ...d, clubId: vit.id }), /background:#1B4F9C;color:#FFFFFF;[^"]*">Zum Vereinsshop</);
  assert.match(brev, />SV Beispielstadt Strickschal</);
  assert.doesNotMatch(utanAdresser(brev), SVENSKA);

  // Bilderna hämtas inte i testet: produkterna får en tom bild ur minnet.
  const bild = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#FFFFFF" } }).png().toBuffer();
  const riktig = globalThis.fetch;
  globalThis.fetch = (async () => new Response(new Uint8Array(bild), { headers: { "Content-Type": "image/png" } })) as typeof fetch;
  try {
    const m = await byggKlubbmejl({ ...d, mail: { ...d.mail, to: ["info@exempel.se"] } }, { origin: "http://localhost", cookie: "" });
    assert.match(m.amne, /Ihre Vereinskollektion/);
    assert.match(m.html, /<html lang="de">/);
    for (const rad of [MEJLTEXTER.de.avslut, MEJLTEXTER.de.tips, MEJLTEXTER.de.fardigt, MEJLTEXTER.de.tillShoppen, "Strickschal · 24,90 €"]) assert.ok(m.html.includes(rad), rad);
    assert.ok(m.text.includes(`Ihr Vereinsshop: ${d.shopUrl}`));
    assert.doesNotMatch(utanAdresser(m.text), SVENSKA);
    const synligt = utanAdresser(m.html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")).replaceAll("Klubb-Logo", "");
    assert.doesNotMatch(synligt, SVENSKA);
    assert.ok(m.bilagor.some((b) => b.filnamn === "plakat-A4.jpg"));
  } finally {
    globalThis.fetch = riktig;
  }
});

test("en tysk klubbs material är inte gammalt förrän något ändrats, och blir det när europriset ändras", async (t) => {
  const { k, design, halsduk } = await klubbMedProdukter("DE", "SV Beispielstadt");
  if (!halsduk) return t.skip("katalogen saknar halsduken");
  await setClubProducts({ ids: [halsduk.id], bolag: "craft" }, { priceEur: 24.9 });
  await createDrafts(design.id, [k.id], { origin: "https://exempel.se" });
  const lage = async () => {
    const [d] = await listDrafts({ bolag: "craft", designId: design.id });
    return (await gammalt([d])).get(d.id)!.skal;
  };
  assert.deepEqual(await lage(), []);
  await setClubProducts({ ids: [halsduk.id], bolag: "craft" }, { priceEur: 29.9 });
  assert.deepEqual(await lage(), ["Priset är ändrat"]);
});

test("samma väg för en svensk klubb är som förut: svenska och kronor", async (t) => {
  const { k, design, halsduk } = await klubbMedProdukter("SE", "Provköpings IF");
  if (!halsduk) return t.skip("katalogen saknar halsduken");
  const visad = (await publishedClubProduct(k.id, halsduk.id))!;
  assert.deepEqual([visad.pris, visad.kop], [`${halsduk.priceSek} kr`, true]);
  // Ett europris på en svensk klubbs produkt ändrar ingenting.
  await setClubProducts({ ids: [halsduk.id], bolag: "craft" }, { priceEur: 24.9 });
  await createDrafts(design.id, [k.id], { origin: "https://exempel.se" });
  const [d] = await listDrafts({ bolag: "craft", designId: design.id });
  const p = d.products.find((x) => x.id === halsduk.id)!;
  assert.deepEqual([p.name, p.priceSek], ["stickad klubbhalsduk", halsduk.priceSek]);
  assert.match(await draftNewsletter(d), new RegExp(`>${halsduk.priceSek} kr<`));
});

test("AI:s uppdrag att skriva om texterna är på klubbens språk", () => {
  assert.match(omskrivning("de").uppdrag, /Deutsch/);
  assert.equal(omskrivning("de").lank, "Hier bestellen:");
  assert.match(omskrivning("sv").uppdrag, /svenska/);
  assert.equal(omskrivning("sv").lank, "Handla här:");
});

test("mejlets svenska ram är ordagrant som förut", () => {
  const t = MEJLTEXTER.sv;
  assert.equal(t.bilagorna({ ai: true, tre: true, film: true }), "De AI-genererade bilderna, filmen, storyn (1080 × 1920) och affischen (A4, att skriva ut) ligger som bilagor, tillsammans med bilderna på produkterna – också i 3D. Filmen är stående och tio sekunder lång, gjord för Instagram Stories, Reels och TikTok.");
  assert.equal(t.bilagorna({ ai: true, tre: false, film: false }), "De AI-genererade bilderna, storyn (1080 × 1920) och affischen (A4, att skriva ut) ligger som bilagor, tillsammans med bilderna på produkterna.");
  const de = MEJLTEXTER.de;
  assert.match(de.bilagorna({ ai: false, tre: false, film: true }), /^Den Film, die Story \(1080 × 1920\) und das Plakat .* finden Sie im Anhang/);
  assert.match(de.bilagorna({ ai: true, tre: false, film: true }), /^Die KI-generierten Bilder, den Film, die Story /);
  assert.match(de.bilagorna({ ai: false, tre: false, film: false }), /^Die Story /);
  assert.equal(t.material({ ai: true, tre: false, film: false }, "jul"), "Vi har gjort färdigt material som ni gärna får använda nu inför jul: AI-genererade bilder (märkta som AI), bilder på produkterna, texter till Instagram och Facebook, en story och en affisch med QR-kod till klubbshoppen.");
  assert.equal(paSpraket(MARKNING_STANDARD, "de").text, "KI-generiertes Bild");
});
