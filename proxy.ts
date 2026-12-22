import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { ACCESS_COOKIE, hasAccess, isOpen, LOGIN_PATH } from "@/lib/access";
import { isBlockedBot } from "@/lib/bots";
import { KAKA, kontonKravs } from "@/lib/konto/kaka";
import { iPortalen, kontoLage } from "@/lib/konto/sparr";
import { farSeKlubbsida } from "@/lib/koppling/bildatkomst";
import { arServern } from "@/lib/koppling/servern";
import { iNwgMiljo, nwgMiljo, producentsida } from "@/lib/miljo";
import { CLUB_MAX_AGE, clubAccess } from "@/lib/newwave/clubLink";
import { ALIAS_HOSTS, SITE } from "@/lib/newwave/site";
import { DEMO_PARAM, isWorkspaceId, WS_COOKIE, WS_MAX_AGE } from "@/lib/newwave/workspaceId";
import { isVisitorId, newVisitorId, VISITOR_COOKIE, VISITOR_MAX_AGE } from "@/lib/visits";

/**
 * In släpps öppna sidor, den som har demots lösenord och den som är inloggad med ett personligt konto (lib/konto).
 * "portal": ett konto med klubbspärr på väg till något som bara personalen når (lib/konto/sparr.ts). Den som också
 * har demots lösenord når demot som vanligt. I New Waves miljö finns inget demo och inget gemensamt lösenord: där
 * släpper bara kontot in, och producenterna når sin egen inloggning.
 */
async function atkomst(request: NextRequest): Promise<"ja" | "portal" | "nej"> {
  // Serverns egna hämtningar (bilderna till mejlen, 3D-bilden) har ingen inloggning men en nyckel som bara servern gör.
  if (isOpen(request.nextUrl.pathname) || arServern(request)) return "ja";
  if (nwgMiljo() && producentsida(request.nextUrl.pathname)) return "ja";
  const oppen = !nwgMiljo() && (await hasAccess(request.cookies.get(ACCESS_COOKIE)?.value));
  if (oppen && process.env.DEMO_PASSWORD) return "ja";
  const sida = !request.nextUrl.pathname.startsWith("/api/") && !/\.[a-z0-9]{2,5}$/i.test(request.nextUrl.pathname);
  const konto = await kontoLage(request.cookies.get(KAKA)?.value, { farsk: sida });
  if (konto) return !konto.sparr || iPortalen(request.nextUrl.pathname, request.nextUrl.searchParams, konto.sparr) ? "ja" : "portal";
  return oppen ? "ja" : "nej";
}

export async function proxy(request: NextRequest) {
  // New Waves egen miljö (lib/miljo.ts): bara plattformen, inga demo- eller konceptsidor.
  if (nwgMiljo()) {
    const lage = iNwgMiljo(request.nextUrl.pathname);
    if (lage === "start") return NextResponse.redirect(new URL("/konto/logga-in", request.url));
    if (lage === "nej") return new NextResponse("Hittades inte.", { status: 404, headers: { "X-Robots-Tag": "noindex, nofollow" } });
  }
  /** API-anrop stannar kvar, så att webhooks och redan utskickade fillänkar fortsätter fungera på den gamla adressen. */
  if (ALIAS_HOSTS.includes(request.headers.get("host") ?? "") && !request.nextUrl.pathname.startsWith("/api/")) {
    const target = new URL(SITE);
    target.pathname = request.nextUrl.pathname;
    target.search = request.nextUrl.search;
    return NextResponse.redirect(target, 308);
  }
  if (process.env.NODE_ENV === "production" && isBlockedBot(request.nextUrl.pathname, request.headers.get("user-agent"))) {
    return new NextResponse("Inte tillgänglig.", { status: 403, headers: { "X-Robots-Tag": "noindex, nofollow" } });
  }
  const far = await atkomst(request);
  const insider = far === "ja";
  // Ett bolags egen klubb: sidorna finns bara för den som får se klubben (lib/koppling/bildatkomst.ts).
  if (insider && !(await farSeKlubbsida(request, request.nextUrl.pathname))) return new NextResponse("Hittades inte.", { status: 404, headers: { "X-Robots-Tag": "noindex, nofollow" } });
  /** Klubbar och deras supportrar med en personlig länk når bara klubbens sidor, utan egen demomiljö – svaren ska Craft se. */
  const club = insider ? null : await clubAccess(request.nextUrl, request.method, (name) => request.cookies.get(name)?.value);
  if (far === "portal" && !club) {
    if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Ditt konto når bara dina egna klubbar." }, { status: 403 });
    return NextResponse.redirect(new URL("/portal", request.url));
  }
  if (!insider && !club) {
    if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Logga in med lösenordet först." }, { status: 401 });
    // Sidorna för den med konto leder till kontots inloggning när konton krävs, och alltid i New Waves egen miljö.
    // Portalen och kontot är bara för den med konto, också innan konton krävs av personalen.
    const medKonto = nwgMiljo() || (kontonKravs() ? /^\/(?:newwave\/craft|portal|konto)(?:\/|$)/ : /^\/(?:portal|konto)(?:\/|$)/).test(request.nextUrl.pathname);
    const login = new URL(medKonto ? "/konto/logga-in" : LOGIN_PATH, request.url);
    const next = request.nextUrl.pathname + request.nextUrl.search;
    if (next !== "/" && next !== "/newwave") login.searchParams.set("till", next);
    return NextResponse.redirect(login);
  }
  const res = club ? NextResponse.next() : workspace(request);
  if (club?.set) res.cookies.set(club.set.name, club.set.value, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: CLUB_MAX_AGE, path: "/" });
  /** Besöksloggens id sätts redan med sidan, så att webbläsarens första anrop till loggen har det. */
  if (!request.nextUrl.pathname.startsWith("/api/") && !isVisitorId(request.cookies.get(VISITOR_COOKIE)?.value)) {
    res.cookies.set(VISITOR_COOKIE, newVisitorId(), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: VISITOR_MAX_AGE, path: "/" });
  }
  return res;
}

function workspace(request: NextRequest) {
  const current = request.cookies.get(WS_COOKIE)?.value;
  /** En delad länk eller QR-kod (`?demo=`) tar med sig avsändarens demomiljö, så att mobilen ser samma butik. */
  const shared = request.nextUrl.searchParams.get(DEMO_PARAM) ?? undefined;
  const join = !request.nextUrl.pathname.startsWith("/api/") && isWorkspaceId(shared) && shared !== current;
  if (!join && (request.nextUrl.pathname.startsWith("/api/") || isWorkspaceId(current))) return NextResponse.next();

  /** Besökaren får en egen demomiljö vid första sidvisningen; API-anrop utan cookie (webhooks) använder grunddatan. */
  const id = join ? shared! : crypto.randomUUID().replace(/-/g, "");
  request.cookies.set(WS_COOKIE, id);
  const res = NextResponse.next({ request: { headers: request.headers } });
  res.cookies.set(WS_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: WS_MAX_AGE, path: "/" });
  return res;
}

export const config = {
  matcher: ["/((?!api/mock-intersport|_next/static|_next/image|favicon.ico).*)"],
};
