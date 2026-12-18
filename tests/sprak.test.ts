import "./hjalp";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { newsletterHtml } from "@/lib/newwave/newsletterHtml";
import { contentTexts, type DraftProduct, inTextDe, textsFor } from "@/lib/poc/content";
import { sprakFor, texter } from "@/lib/sprak";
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
  assert.match(texts.newsletter.body, /Strickschal \(399 SEK\)/);
  assert.match(mail.subject, /Ihre Vereinskollektion/);
  assert.equal(mail.to[0], "info@fc.de");
  assert.doesNotMatch(`${texts.instagram}${texts.facebook}${texts.newsletter.body}${mail.body}`, /\b(och|klubb|Hälsningar)\b/);
  assert.equal(inTextDe("Tee Junior 160 gsm"), "Kinder-T-Shirt");
});

test("svenska som förut: samma texter som innan språken fanns", () => {
  const { texts } = textsFor("sv", indata);
  assert.deepEqual(texts, contentTexts(indata));
  assert.match(texts.instagram, /klubbkollektion är här!/);
});

test("nyhetsbrevet: tyska knappen och foten, svenska oförändrad", () => {
  const bas = { origin: "https://x.se", club: { name: "AIK", logo: "", website: "https://aik.se" }, colors: { primary: "#000", accent: "#ff0", onAccent: "#000" }, subject: "Ämne", body: "Hej", slogan: "S", products: [{ name: "T-shirt", priceSek: 1299, mockupUrl: "/a.png" }], shopUrl: "https://x.se/shop" };
  const sv = newsletterHtml(bas);
  assert.match(sv, /<html lang="sv">/);
  assert.match(sv, />Till klubbens butik</);
  assert.match(sv, />1299 kr</);
  assert.match(sv, /står på AIK:s utskickslista/);
  const de = newsletterHtml({ ...bas, sprak: "de" });
  assert.match(de, /<html lang="de">/);
  assert.match(de, />Zum Vereinsshop</);
  assert.match(de, /im Verteiler von AIK stehen/);
  assert.match(de, />Abmelden</);
  assert.equal(texter("sv").kollektion, "Klubbkollektionen");
});
