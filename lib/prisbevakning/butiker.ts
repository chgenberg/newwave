import type { Butik } from "./db";

/**
 * Butikerna piloten läser, per land, kartlagda 7 december 2026. Huvudvägen är butikens sida med Craft-produkter
 * (`marke`): den bläddras igenom och varje produktsida jämförs med artiklarna på EAN eller artikelnummer. Sökning (`sok`,
 * {q}) används bara där den fungerar. `hamtning` är "direkt" när sidorna går att läsa utan JavaScript, annars
 * "webblasare" (en riktig Chrome som går in via startsidan som en besökare). Sajter som blockerade vid kartläggningen
 * står kvar: körningen provar som besökare och markerar dem som blockerade om de stoppar oss.
 */
type Post = Omit<Butik, "status" | "anteckning"> & { anteckning?: string; status?: string };

const b = (land: Butik["land"], id: string, namn: string, doman: string, marke: string | null, hamtning: Butik["hamtning"], extra: Partial<Post> = {}): Post => ({ id: `${id}/${land}`, land, namn, doman, marke, sok: null, hamtning, kalla: "lista", ...extra });

export const BUTIKER: Post[] = [
  // Sverige
  b("se", "xxl.se", "XXL", "xxl.se", "sitemap:https://www.xxl.se/sitemaps/auto/live-product/sitemapindex.xml", "direkt", { anteckning: "Craft-sidan visar bara ett urval – produkterna hittas i XXL:s produktsitemap" }),
  b("se", "intersport.se", "Intersport", "intersport.se", "https://www.intersport.se/craft", "direkt"),
  b("se", "sportamore.com", "Sportamore", "sportamore.com", "https://sportamore.com/collections/craft", "direkt"),
  b("se", "outnorth.com", "Outnorth", "outnorth.com", "https://www.outnorth.com/se/varumarken/craft", "direkt"),
  b("se", "stadium.se", "Stadium", "stadium.se", "https://www.stadium.se/varumarken/craft", "webblasare"),
  b("se", "addnature.com", "Addnature", "addnature.com", "https://www.addnature.com/sv/trademarks/craft", "direkt", { status: "avstangd", anteckning: "Sidorna saknar EAN och Crafts artikelnummer – kan inte matchas säkert" }),
  b("se", "sportshopen.com", "Sportshopen", "sportshopen.com", "https://www.sportshopen.com/sv-se/varumarken/craft/", "direkt", { status: "avstangd", anteckning: "Sidorna saknar EAN och Crafts artikelnummer – kan inte matchas säkert" }),
  // Norge
  b("no", "xxl.no", "XXL", "xxl.no", "sitemap:https://www.xxl.no/sitemaps/auto/live-product/sitemapindex.xml", "direkt", { anteckning: "Craft-sidan visar bara ett urval – produkterna hittas i XXL:s produktsitemap" }),
  b("no", "intersport.no", "Intersport", "intersport.no", "https://www.intersport.no/craft", "direkt"),
  b("no", "sport1.no", "Sport 1", "sport1.no", "https://www.sport1.no/craft", "direkt"),
  b("no", "antonsport.no", "Anton Sport", "antonsport.no", "https://www.antonsport.no/craft", "webblasare"),
  // Danmark
  b("dk", "intersport.dk", "Intersport", "intersport.dk", "https://intersport.dk/collections/craft", "direkt"),
  b("dk", "21run.com", "21RUN", "21run.com", "https://21run.com/dk/maerker/craft?p={sida}", "direkt"),
  b("dk", "sportsworld.dk", "Sports World", "sportsworld.dk", "https://www.sportsworld.dk/craft", "webblasare", { status: "avstangd", anteckning: "Sidorna saknar EAN och Crafts artikelnummer – kan inte matchas säkert" }),
  b("dk", "boozt.com", "Boozt", "boozt.com", "https://www.boozt.com/dk/da/craft", "webblasare"),
  b("dk", "eventyrsport.dk", "Eventyrsport", "eventyrsport.dk", "https://www.eventyrsport.dk/craft", "webblasare"),
  // Tyskland
  b("de", "bergfreunde.de", "Bergfreunde", "bergfreunde.de", "https://www.bergfreunde.de/marken/craft/", "direkt"),
  b("de", "bergzeit.de", "Bergzeit", "bergzeit.de", "https://www.bergzeit.de/marken/craft/", "direkt"),
  b("de", "21run.com", "21RUN", "21run.com", "https://21run.com/marken/craft?p={sida}", "direkt"),
  b("de", "intersport.de", "Intersport", "intersport.de", "https://www.intersport.de/d/marken/craft", "direkt"),
  b("de", "zalando.de", "Zalando", "zalando.de", "https://www.zalando.de/craft/", "direkt"),
  b("de", "rosebikes.de", "ROSE Bikes", "rosebikes.de", "https://www.rosebikes.de/de/bekleidung?brand=CRAFT", "direkt"),
  b("de", "sport-bittl.com", "Sport Bittl", "sport-bittl.com", "https://www.sport-bittl.com/de/craft/", "webblasare"),
  b("de", "decathlon.de", "Decathlon", "decathlon.de", "https://www.decathlon.de/brands/craft", "webblasare"),
  b("de", "bike-discount.de", "Bike-Discount", "bike-discount.de", "https://www.bike-discount.de/de/craft", "webblasare"),
  b("de", "bike24.de", "BIKE24", "bike24.de", "https://www.bike24.de/marken/craft", "webblasare"),
  b("de", "sportscheck.com", "SportScheck", "sportscheck.com", "https://www.sportscheck.com/craft/", "webblasare"),
  b("de", "galaxus.de", "Galaxus", "galaxus.de", "https://www.galaxus.de/de/brand/craft-1170", "webblasare"),
  b("de", "amazon.de", "Amazon.de", "amazon.de", null, "webblasare", { status: "avstangd", anteckning: "Amazons villkor förbjuder skrapning – priset behöver hämtas via Amazons verktyg för varumärken eller Google Shopping" }),
];
