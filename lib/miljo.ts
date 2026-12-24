/**
 * New Waves egen miljö (leverantörssvaret A.1): med `NWG_MILJO=1` når man bara plattformen – inloggningen, Crafts och
 * Merch Mechanics dashboard med klubbflödet, portalen, förslagen, materialet och producenterna. Demo- och
 * konceptsidorna, demobutikerna, designmotorn (konceptstudion), chattsupporten, provningen med kameran, halsduksagenten
 * (stickat är dolt i flödet), de äldre AI-tjänsterna, omvärlds- och prisbevakningen och Circle K svarar 404, och
 * startsidan leder till inloggningen. Kundens orderstatus finns kvar: adressen står i svaret på varje order.
 *
 * Utan variabeln är allt som förut. Ren funktion utan Next, så att proxy.ts och testerna läser samma lista.
 */
export const nwgMiljo = () => process.env.NWG_MILJO === "1";

/** Sidor (prefix) som finns i New Waves miljö. */
const SIDOR = [
  "/konto",
  "/logga-in",
  "/portal",
  "/forslag",
  "/saljmaterial",
  "/material",
  "/producent",
  "/newwave/tre",
  "/oversatt",
];

/** Kundens orderstatus, det enda i klubbshopparna som finns i New Waves miljö. */
const ORDERSTATUS = /^\/intersport\/[a-z0-9-]{1,120}\/order\/(?!hitta$)[^/]+$/;

/**
 * Stickeriets och tryckeriets inloggning och kö. De har inga personliga konton, så proxyn släpper fram dem till
 * inloggningen; varje sida, fil och knapp kontrollerar producentens inloggning själv (components/poc/producer/access.ts).
 */
export const producentsida = (p: string) => under(p, "/logga-in") || under(p, "/producent");

/** Det som är fel i miljöns inställningar, för serverns logg vid starten. */
export function miljofel(env: Record<string, string | undefined> = process.env): string[] {
  const adress = env.SITE_URL?.trim();
  const fel: string[] = [];
  if (adress && !/^https?:\/\/[a-z0-9.-]+(?::\d+)?\/*$/i.test(adress)) fel.push("SITE_URL ska vara bara adressen, t.ex. https://klubb.exempel.se");
  if (env.NWG_MILJO === "1" && env.NODE_ENV === "production" && !adress) fel.push("NWG_MILJO=1 utan SITE_URL: länkarna i inloggningsmejlen leder till fel adress");
  return fel;
}

/** Crafts dashboard: klubbflödet och sidorna det leder till, och Crafts egna verktyg. Prov- och konceptsidorna är inte med. */
const DASHBOARD = ["oversikt", "klubbkollektion", "bildmallar", "forslag", "saljmaterial", "bestallningar", "register", "anvandare", "bolag", "shoppar", "utskick", "integration", "ordrar", "designa", "sasonger", "halsdukar", "produkter", "kanaler", "export", "ai", "historik"];

/** API:er för demo, koncept, chattsupport, kameran, halsduksagenten, de äldre AI-tjänsterna och bevakningen. Allt annat API svarar som förut (och kräver inloggning). */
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
  // De äldre AI-tjänsterna bakom konceptstudion, autopiloten och klubbens demo.
  "/api/v1/artwork",
  "/api/v1/photos",
  "/api/v1/logo-photos",
  "/api/v1/content",
  "/api/v1/news",
  "/api/v1/signals",
  "/api/v1/review",
  "/api/v1/newwave/brand",
  "/api/v1/newwave/brandbook",
  "/api/v1/newwave/ideas",
  "/api/v1/newwave/weekly",
  "/api/v1/newwave/craft/brief",
  // Konceptdashboardens godkännanden, kampanjer och regler, demohubben och teknikbladet. Ingen sida som är öppen använder dem.
  "/api/v1/newwave/approvals",
  "/api/v1/newwave/craft/campaigns",
  "/api/v1/newwave/craft/rules",
  "/api/v1/newwave/designs",
  "/api/v1/newwave/klubbprofil",
  "/api/v1/newwave/hub",
  "/api/v1/newwave/teknik",
  // Demobutikerna, autopiloten och klubblistan med Circle K.
  "/api/v1/clubs",
  "/api/v1/drops",
  "/api/v1/personalize",
  "/api/v1/publish",
  "/api/v1/webhooks",
  "/api/v1/newwave/quotes",
  "/api/v1/newwave/reseller",
  // Den låtsade butiken: proxy.ts släpper förbi den, så den frågar själv.
  "/api/mock-intersport",
  // Omvärlds- och prisbevakningen.
  "/api/v1/craft/omvarld",
  "/api/v1/craft/prisbevakning",
];

const under = (p: string, prefix: string) => p === prefix || p.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`) || (prefix.endsWith("/") && p.startsWith(prefix));

/** Får sökvägen nås i New Waves miljö? `"start"` för startsidan, som leder till inloggningen. */
export function iNwgMiljo(p: string): "ja" | "nej" | "start" {
  if (p === "/" || p === "/newwave") return "start";
  if (p.startsWith("/api/")) return STANGDA_API.some((x) => under(p, x)) ? "nej" : "ja";
  if (p.startsWith("/_next/") || /\.[a-z0-9]{2,5}$/i.test(p)) return "ja";
  if (SIDOR.some((x) => under(p, x)) || ORDERSTATUS.test(p)) return "ja";
  if (p === "/newwave/craft") return "ja";
  // Konceptstudion i dashboarden. Sidan där ett eget wordmark laddas upp (designa/ordmarken) hör till klubbflödet.
  if (p === "/newwave/craft/designa") return "nej";
  const m = /^\/newwave\/(craft|merch-mechanics)\/([^/]+)/.exec(p);
  if (m) return DASHBOARD.includes(m[2]) ? "ja" : "nej";
  return "nej";
}
