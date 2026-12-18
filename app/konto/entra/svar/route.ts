import { ENTRA_KAKA, entraSvar } from "@/lib/konto/entra";
import { KAKA, kontoNyckel } from "@/lib/konto/kaka";
import { skapaSession } from "@/lib/konto/repo";
import { efterInloggning, LOGIN_SIDA } from "@/lib/konto/session";
import { sessionskaka } from "@/lib/konto/token";
import { SITE } from "@/lib/newwave/site";

export const dynamic = "force-dynamic";

const PROD = process.env.NODE_ENV === "production";

function kaka(req: Request, namn: string) {
  for (const del of (req.headers.get("cookie") ?? "").split(";")) {
    const i = del.indexOf("=");
    if (i > 0 && del.slice(0, i).trim() === namn) return del.slice(i + 1).trim();
  }
}

/** Svaret från Microsoft: kontrollerar det, loggar in och skickar vidare. Tillståndets kaka tas bort i båda fallen. */
export async function GET(req: Request) {
  const ut = await entraSvar(kontoNyckel(), new URL(req.url), kaka(req, ENTRA_KAKA), `${SITE}/konto/entra/svar`).catch((e) => {
    console.error("konto/entra/svar", e instanceof Error ? e.message : e);
    return { ok: false as const, fel: "svar" as const };
  });
  const h = new Headers();
  h.append("Set-Cookie", `${ENTRA_KAKA}=; Path=/konto/entra; HttpOnly; SameSite=Lax; Max-Age=0${PROD ? "; Secure" : ""}`);
  if (!ut.ok) {
    h.set("Location", new URL(`${LOGIN_SIDA}?fel=${ut.fel}`, SITE).toString());
    return new Response(null, { status: 303, headers: h });
  }
  const company = ut.memberships.length === 1 ? ut.memberships[0].companyId : null;
  const s = await skapaSession(ut.userId, "entra", company);
  h.append("Set-Cookie", `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}; Path=/; HttpOnly; SameSite=Lax; Expires=${s.expiresAt.toUTCString()}${PROD ? "; Secure" : ""}`);
  h.set("Location", new URL(efterInloggning({ company: company ? { id: company, name: "" } : null, memberships: ut.memberships }, ut.till), SITE).toString());
  return new Response(null, { status: 303, headers: h });
}
