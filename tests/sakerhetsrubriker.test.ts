import assert from "node:assert/strict";
import { test } from "node:test";
import nextConfig from "@/next.config";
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
