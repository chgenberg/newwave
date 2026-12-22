import "./hjalp";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { newsletterHtml } from "@/lib/newwave/newsletterHtml";
import { contentTexts, type DraftProduct, inTextDe, textsFor } from "@/lib/poc/content";
import { prisIValutan, sprakFor, texter } from "@/lib/sprak";
import { stang, testdatabas } from "./hjalp";

/** Språkgrunden (krav 2.4): tyska för klubbar i Tyskland, svenska som förut för alla andra. */

before(testdatabas);
after(stang);

const produkter: DraftProduct[] = [
  { id: "1", sku: "a", title: "UM Hoodie (OCS-RCS) Regular Fit", name: "hoodie", priceSek: 0, mockupUrl: "" },
  { id: "2", sku: "b", title: "FC Provstadt Halsduk", name: "stickad klubbhalsduk", priceSek: 399, mockupUrl: "" },
];
const indata = { club: "FC Provstadt", sport: "Fußball", to: ["info@fc.de"], products: produkter, shopUrl: "https://x.se/shop", season: null, design: "Retro" };

test("språket följer landet: DE ger tyska, allt annat svenska", () => {
  assert.equal(sprakFor("DE"), "de");
  assert.equal(sprakFor("SE"), "sv");
  assert.equal(sprakFor(undefined), "sv");
  assert.equal(sprakFor("NO"), "sv");
});

test("tyska texter och mejl, med tyska produktnamn och priser", () => {
  const { texts, mail } = textsFor("de", indata);
  assert.match(texts.instagram, /^Die Vereinskollektion von FC Provstadt ist da!/);
  assert.match(texts.instagram, /Hoodie und Strickschal in Vereinsfarben/);
  assert.match(texts.newsletter.body, /Strickschal \(399,00 €\)/);
  assert.match(mail.subject, /Ihre Vereinskollektion/);
  assert.equal(mail.to[0], "info@fc.de");
  assert.doesNotMatch(`${texts.instagram}${texts.facebook}${texts.newsletter.body}${mail.body}`, /\b(och|klubb|Hälsningar)\b/);
  assert.equal(inTextDe("Tee Junior 160 gsm"), "Kinder-T-Shirt");
});

test("priset i klubbens valuta: euro sätts av en person och kronor räknas aldrig om", () => {
  assert.equal(prisIValutan({ priceSek: 199 }, "SE"), 199);
  assert.equal(prisIValutan({ priceSek: 199, priceEur: 24.9 }, undefined), 199);
  assert.equal(prisIValutan({ priceSek: 199 }, "DE"), 0);
  assert.equal(prisIValutan({ priceSek: 199, priceEur: 24.9 }, "DE"), 24.9);
  assert.equal(texter("de").kr(1249.5), "1.249,50 €");
  assert.equal(texter("sv").kr(199), "199 kr");
});

test("svenska som förut: samma texter som innan språken fanns", () => {
  const { texts } = textsFor("sv", indata);
  assert.deepEqual(texts, contentTexts(indata));
  assert.match(texts.instagram, /klubbkollektion är här!/);
});

test("nyhetsbrevet: tyska knappen och foten, svenska oförändrad", () => {
  const bas = { origin: "https://x.se", club: { name: "AIK", logo: "", website: "https://aik.se" }, colors: { primary: "#000", accent: "#ff0", onAccent: "#000" }, subject: "Ämne", body: "Hej", slogan: "S", products: [{ name: "T-shirt", priceSek: 1299, mockupUrl: "/a.png" }], shopUrl: "https://x.se/shop" };
  const lankad = { ...bas, body: "Hej https://x.se/shop" };
  const sv = newsletterHtml(lankad);
  assert.match(sv, />AIK:s butik</);
  assert.match(sv, /S – nytt i AIK:s butik</);
  assert.match(sv, />Trycks när du beställer – varje köp stöttar AIK\.</);
  assert.match(sv, /<html lang="sv">/);
  assert.match(sv, />Till klubbens butik</);
  assert.match(sv, />1299 kr</);
  assert.match(sv, /står på AIK:s utskickslista/);
  const de = newsletterHtml({ ...lankad, body: "Hallo https://x.se/shop", products: [{ ...bas.products[0], priceSek: 24.9 }, { name: "Hoodie", priceSek: 0, mockupUrl: "/b.png" }], sprak: "de" });
  assert.match(de, /<html lang="de">/);
  assert.match(de, />Zum Vereinsshop</);
  assert.match(de, /weil du im Verteiler von AIK stehst/);
  assert.match(de, />Abmelden</);
  assert.match(de, />24,90 €</);
  assert.match(de, /S – neu im Vereinsshop</);
  assert.match(de, />Auf Bestellung gedruckt – jeder Kauf unterstützt AIK\.</);
  // Inget pris: inget "0,00 €", och ingen svenska kvar i ramen.
  assert.doesNotMatch(de, /0,00|SEK| kr<|butik|Trycks|köp|beställ/);
  assert.equal(texter("sv").kollektion, "Klubbkollektionen");
});
