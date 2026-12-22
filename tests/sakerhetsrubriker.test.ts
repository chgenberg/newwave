import assert from "node:assert/strict";
import { test } from "node:test";
import nextConfig from "@/next.config";
import { isOpen, OPEN } from "@/lib/access";
import { isBlockedBot } from "@/lib/bots";
import { sakerhetsrubriker } from "@/lib/sakerhetsrubriker";

/** Rubrikerna som alla svar bär: sidornas CSP, API:ernas strängare, och de vanliga skydden. */

const rubriker = (utveckling: boolean, source: string) => Object.fromEntries((sakerhetsrubriker(utveckling).find((r) => r.source === source)?.headers ?? []).map((h) => [h.key, h.value]));

test("sidorna kör bara sajtens egna skript och visas bara i en ram på sajten", () => {
  const csp = rubriker(false, "/((?!api/).*)")["Content-Security-Policy"];
  for (const del of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'", "connect-src 'self' data: blob:"]) assert.ok(csp.split("; ").includes(del), del);
  // 3D-modellerna packas upp med WebAssembly; eval och andra värdars skript släpps aldrig fram i produktion.
  assert.match(csp, /script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/);
  assert.doesNotMatch(csp, /'unsafe-eval'|script-src[^;]*https:|connect-src[^;]*(?:ws|https):/);
  assert.match(rubriker(true, "/((?!api/).*)")["Content-Security-Policy"], /'unsafe-eval'.*ws:/);
});

test("inget i ett svar från API:erna får köras", () => {
  assert.match(rubriker(false, "/api/:path*")["Content-Security-Policy"], /^script-src 'none'; object-src 'none'/);
});

test("alla svar har skydden, och de ligger i Next.js konfiguration", async () => {
  const alla = rubriker(false, "/:path*");
  assert.deepEqual([alla["X-Content-Type-Options"], alla["X-Frame-Options"], alla["Strict-Transport-Security"]], ["nosniff", "SAMEORIGIN", "max-age=31536000"]);
  // Kameran används av provningen av halsduken på sajten själv.
  assert.match(alla["Permissions-Policy"], /camera=\(self\)/);
  assert.equal(rubriker(true, "/:path*")["Strict-Transport-Security"], undefined);
  const satta = (await nextConfig.headers!()).flatMap((r) => r.headers.map((h) => h.key));
  for (const namn of ["X-Robots-Tag", "Content-Security-Policy", "X-Frame-Options", "Referrer-Policy"]) assert.ok(satta.includes(namn), namn);
});

test("andra system når API:erna de har nyckel till, också med vanliga HTTP-klienter", () => {
  const klienter = ["curl/8.7.1", "python-requests/2.32", "Go-http-client/2.0", "Java/21", "okhttp/4.12", "axios/1.7", "", null];
  for (const adress of ["/api/v1/historik/handelser", "/api/v1/historik/ai", "/api/v1/kanal/produkter", "/api/v1/kanal/bild/x.jpg", "/api/v1/b2b/status", "/api/v1/halsduk/personlig", "/api/v1/hub/openapi", "/api/v1/orders", "/api/v1/producers/tryckeri/jobs"])
    for (const klient of klienter) {
      assert.equal(isBlockedBot(adress, klient), false, `${adress} med ${klient}`);
      assert.equal(isOpen(adress), true, `${adress} kontrollerar nyckeln själv`);
    }
  // Sidorna och det som kräver inloggning är stängda för dem som förut.
  for (const adress of ["/newwave/craft/historik", "/api/v1/craft/revision", "/api/v1/craft/designs"]) assert.equal(isBlockedBot(adress, "curl/8.7.1"), true, adress);
});

/** Öppna API:er som bara webbläsaren anropar: där ska skript och crawlers fortfarande stoppas. */
const BARA_WEBBLASAREN: Record<string, string> = {
  "/api/v1/besok": "Räknar besökare; ett skript är ingen besökare.",
  "/api/v1/forslag/": "Kunden öppnar säljarens förslag i webbläsaren.",
  "/api/v1/salj/": "Säljmaterialets bilder och filer hämtas av den som öppnat länken i webbläsaren.",
  "/api/mock-intersport": "Den låtsade butiken i demot.",
};

test("ett nytt API med egen nyckel släpps också förbi skyddet mot robotar", () => {
  const apier = OPEN.filter((p) => p.startsWith("/api/"));
  assert.ok(apier.length > 10);
  for (const p of apier) {
    const stoppas = isBlockedBot(p.endsWith("/") ? `${p}x` : p, "curl/8.7.1");
    assert.equal(stoppas, p in BARA_WEBBLASAREN, stoppas ? `${p} står i lib/access.ts men inte i lib/bots.ts: i produktionen får systemet 403 innan nyckeln prövas` : p);
  }
  for (const p of Object.keys(BARA_WEBBLASAREN)) assert.ok(OPEN.includes(p), `${p} finns inte längre: ta bort undantaget`);
});
