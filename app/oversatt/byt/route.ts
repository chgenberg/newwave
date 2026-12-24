import { NextResponse } from "next/server";
import { LANG_COOKIE } from "@/lib/newwave/sportshop/i18n";
import { lasSprak, SPRAK_KAKA, SPRAK_MAX_AGE } from "@/lib/oversatt/sprak";

/** Bara sidor på den här sajten: "//annan.se" och "/\\annan.se" är andra adresser för webbläsaren. */
function harifran(till: string | null) {
  if (!till?.startsWith("/")) return "/";
  try {
    const u = new URL(till, "http://har");
    return u.host === "har" ? u.pathname + u.search : "/";
  } catch {
    return "/";
  }
}

/** Byter språk och går tillbaka till samma sida. Servern sätter cookien: då står valet kvar i ett år också i Safari. */
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const res = new NextResponse(null, { status: 303, headers: { Location: harifran(q.get("till")), "Cache-Control": "no-store" } });
  const sprak = lasSprak(q.get("sprak"));
  const kaka = { path: "/", maxAge: SPRAK_MAX_AGE, sameSite: "lax", secure: process.env.NODE_ENV === "production" } as const;
  res.cookies.set(SPRAK_KAKA, sprak, kaka);
  // Sportbutiken har egna texter på tyska; på de andra språken översätts den från svenska som resten av sidorna.
  res.cookies.set(LANG_COOKIE, sprak === "de" ? "de" : "sv", kaka);
  return res;
}
