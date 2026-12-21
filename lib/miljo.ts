/**
 * New Waves egen miljö (leverantörssvaret A.1): med `NWG_MILJO=1` når man bara plattformen – inloggningen, Crafts och
 * Merch Mechanics dashboard med klubbflödet, portalen, förslagen, materialet, butikerna och producenterna. Demo- och
 * konceptsidor, chattsupporten, provningen med kameran och halsduksagenten (stickat är dolt i flödet) svarar 404, och
 * startsidan leder till inloggningen. Utan variabeln är allt som förut. Ren funktion utan Next, så att proxy.ts och
 * testerna läser samma lista.
 */
export const nwgMiljo = () => process.env.NWG_MILJO === "1";

/** Sidor (prefix) som finns i New Waves miljö. */
const SIDOR = [
  "/konto",
  "/logga-in",
  "/portal",
  "/forslag",
  "/material",
  "/producent",
  "/intersport",
  "/api-docs",
  "/newwave/studio",
  "/newwave/klubbar",
  "/newwave/s/",
  "/newwave/shop",
  "/newwave/sportshop",
  "/newwave/tre",
];

/** Crafts dashboard: klubbflödet och sidorna det leder till, och Crafts egna verktyg. Prov- och konceptsidorna är inte med. */
const DASHBOARD = ["oversikt", "klubbkollektion", "bildmallar", "bestallningar", "register", "anvandare", "shoppar", "utskick", "integration", "ordrar", "designa", "material", "sasonger", "prisbevakning", "omvarldsbevakning", "produkter", "kanaler", "export"];

/** API:er för demo, koncept, chattsupport, kameran och halsduksagenten. Allt annat API svarar som förut (och kräver inloggning). */
const STANGDA_API = [
  "/api/v1/demo/",
  "/api/v1/poc/demo",
  "/api/v1/newwave/demo",
  "/api/v1/newwave/derby",
  "/api/v1/newwave/support",
  "/api/v1/newwave/scene",
  "/api/v1/newwave/klubbagent",
  "/api/v1/concepts",
  "/api/v1/scarf/",
  "/api/v1/halsduk/agent",
];

const under = (p: string, prefix: string) => p === prefix || p.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`) || (prefix.endsWith("/") && p.startsWith(prefix));

/** Får sökvägen nås i New Waves miljö? `"start"` för startsidan, som leder till inloggningen. */
export function iNwgMiljo(p: string): "ja" | "nej" | "start" {
  if (p === "/" || p === "/newwave") return "start";
  if (p.startsWith("/api/")) return STANGDA_API.some((x) => under(p, x)) ? "nej" : "ja";
  if (p.startsWith("/_next/") || /\.[a-z0-9]{2,5}$/i.test(p)) return "ja";
  if (SIDOR.some((x) => under(p, x))) return "ja";
  if (p === "/newwave/craft") return "ja";
  const m = /^\/newwave\/(craft|merch-mechanics)\/([^/]+)/.exec(p);
  if (m) return DASHBOARD.includes(m[2]) ? "ja" : "nej";
  return "nej";
}
