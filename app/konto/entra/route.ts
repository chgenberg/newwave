import { ENTRA_KAKA, entraFinns, entraStart } from "@/lib/konto/entra";
import { kontoNyckel } from "@/lib/konto/kaka";
import { intern, LOGIN_SIDA } from "@/lib/konto/session";
import { SITE } from "@/lib/newwave/site";

export const dynamic = "force-dynamic";

const PROD = process.env.NODE_ENV === "production";

/** Startar inloggningen med Microsoft: tillståndet i en kaka, och vidare till Microsoft. */
export async function GET(req: Request) {
  const h = new Headers();
  if (!entraFinns()) {
    h.set("Location", new URL(LOGIN_SIDA, SITE).toString());
    return new Response(null, { status: 303, headers: h });
  }
  const till = intern(new URL(req.url).searchParams.get("till"));
  try {
    const { url, tillstand } = await entraStart(kontoNyckel(), `${SITE}/konto/entra/svar`, till);
    h.set("Location", url.toString());
    h.append("Set-Cookie", `${ENTRA_KAKA}=${tillstand}; Path=/konto/entra; HttpOnly; SameSite=Lax; Max-Age=600${PROD ? "; Secure" : ""}`);
  } catch (e) {
    console.error("konto/entra", e instanceof Error ? e.message : e);
    h.set("Location", new URL(`${LOGIN_SIDA}?fel=svar`, SITE).toString());
  }
  return new Response(null, { status: 303, headers: h });
}
