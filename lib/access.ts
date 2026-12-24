/**
 * Lösenordet till demot ligger i `DEMO_PASSWORD`; utan det är sajten öppen. Cookien bär en hash av lösenordet, så att
 * ett nytt lösenord loggar ut alla och cookien inte går att skriva själv. Statistiksidan har ett eget lösenord i
 * `ADMIN_PASSWORD`, eftersom mottagarna av demot har demolösenordet.
 */
export const ACCESS_COOKIE = "nw-access";
export const ADMIN_COOKIE = "nw-admin";
export const ACCESS_MAX_AGE = 60 * 60 * 24 * 30;
export const LOGIN_PATH = "/newwave/las";
export const STATS_PATH = "/newwave/besok";

/**
 * Öppna utan lösenord: inloggningen, besöksloggen, robots.txt och adresser som andra system hämtar från. Flödets API:er
 * (ordrar från butiken, producenternas kö och filer, katalogen och säsongsschemat) anropas av Intersport, New Waves hubb,
 * tryckeriet, stickeriet och ett schema – de kontrollerar själva nyckel eller inloggning (lib/poc/auth.ts). Hubbens
 * routes under /api/v1/hub/ kontrollerar själva signaturen (händelserna och fillänkarna) eller nyckeln (schemat).
 * Ett API som andra system anropar behöver också stå i lib/bots.ts; tests/sakerhetsrubriker.test.ts säger till.
 */
export const OPEN = [
  LOGIN_PATH,
  // Inloggningen med personligt konto: e-postlänken, Microsoft och svaret därifrån (lib/konto).
  "/konto/logga-in",
  "/konto/lank",
  "/konto/entra",
  "/konto/entra/",
  // Språkvalet och ordboken till inloggningssidorna (lib/oversatt): bara gränssnittets texter.
  "/oversatt/",
  "/robots.txt",
  "/api/v1/besok",
  "/api/mock-intersport",
  "/api/v1/newwave/hub/filer/",
  "/api/v1/orders",
  "/api/v1/orders/",
  "/api/v1/producers/",
  "/api/v1/catalog",
  "/api/v1/craft/sasong/kor",
  "/api/v1/hub/",
  "/api/v1/poc/rensa",
  // Det delade klubbmaterialet: länken är signerad och visar bara det som är godkänt (lib/poc/material.ts).
  "/material/",
  "/api/v1/material/",
  // New Waves besked om en beställning efter att den skickats: egen nyckel (app/api/v1/b2b/status).
  "/api/v1/b2b/status",
  // Försäljning från ett anslutet system: egen nyckel (app/api/v1/forsaljning).
  "/api/v1/forsaljning",
  "/api/v1/forsaljning/openapi",
  // Säljarens förslag till kunden: signerad länk, bara förslagets produkter (lib/forslag).
  "/forslag/",
  "/api/v1/forslag/",
  // Säljbladen och presentationerna: signerad länk som går att återkalla, bara det egna materialet (lib/salj/delning.ts).
  "/saljmaterial/",
  "/api/v1/salj/",
  // Förhandsbilden av en halsduk och ett plagg med namn, och produktflödet till andra webbshoppar: alla kontrollerar själva nyckel,
  // signatur eller inloggning (lib/koppling).
  "/api/v1/halsduk/personlig",
  "/api/v1/namn/bild",
  "/api/v1/kanal/",
  // Händelserna och AI-användningen till bolagets egna system: egen läsnyckel (lib/historik/nycklar.ts).
  "/api/v1/historik/",
];

/** Bilderna i public: bildoptimeringen hämtar dem internt utan besökarens cookie, och delningsbilden ska synas i chattar. Filmerna kräver lösenordet. */
const PUBLIC_IMAGE = /^\/(?!api\/)[^?#]+\.(?:jpe?g|png|webp|avif|gif|svg|ico)$/i;

export const isOpen = (path: string) => PUBLIC_IMAGE.test(path) || OPEN.some((p) => path === p || (p.endsWith("/") && path.startsWith(p)));

export type AccessScope = "access" | "admin";

export async function accessToken(password: string, scope: AccessScope = "access") {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`nw-${scope}:${password}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Om cookien bär demolösenordet; utan lösenord är sajten öppen för alla. */
export async function hasAccess(cookie: string | undefined) {
  const password = process.env.DEMO_PASSWORD;
  return !password || cookie === (await accessToken(password));
}

export async function isAdmin(cookie: string | undefined) {
  const password = process.env.ADMIN_PASSWORD;
  return Boolean(password && cookie === (await accessToken(password, "admin")));
}

/** Vart besökaren ska efter inloggningen: bara en sökväg på den här sajten. */
export function safeNext(raw: unknown) {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.length > 500) return "/newwave";
  const base = "http://sajten.invalid";
  const url = new URL(raw, base);
  return url.origin === base ? url.pathname + url.search + url.hash : "/newwave";
}
