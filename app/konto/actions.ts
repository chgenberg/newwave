"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { clientIp, createLimiter } from "@/lib/demoLimit";
import { inloggningsmejl, skicka } from "@/lib/konto/epost";
import { geForstaAdmin, vantandeBolag } from "@/lib/konto/forstaAdmin";
import { anvandareMedEpost, anvandLank, avslutaSession, bytBolag, giltigEpost, inloggning, logga, medlemskap, skapaAnvandare, skapaLank, skapaSession } from "@/lib/konto/repo";
import { efterInloggning, hemFor, intern, LOGIN_SIDA, rensaSessionskaka, sattSessionskaka, sessionsId } from "@/lib/konto/session";
import { SITE } from "@/lib/newwave/site";

/**
 * Högst fem länkar per adress och tjugo per IP-adress i timmen. Utanför produktion loggar alla prov in från samma
 * dator, så där gäller tjugo per adress och tusen per IP-adress.
 */
const PROD = process.env.NODE_ENV === "production";
const perIp = createLimiter(() => ({ perKey: PROD ? 20 : 1000, global: 2000, windowMs: 60 * 60 * 1000 }));
const perAdress = createLimiter(() => ({ perKey: PROD ? 5 : 20, global: 2000, windowMs: 60 * 60 * 1000 }));

export type LankSvar = { skickad: true; utveckling?: string } | { fel: string } | null;

/**
 * Skickar en inloggningslänk. Svaret är detsamma oavsett om adressen finns, så att ingen kan pröva sig fram till vilka
 * som har konto. Utanför produktion utan mejltjänst visas länken direkt.
 */
export async function begarLank(_prev: LankSvar, form: FormData): Promise<LankSvar> {
  const epost = String(form.get("epost") ?? "").trim();
  const till = intern(form.get("till"));
  if (!giltigEpost(epost)) return { fel: "Skriv en e-postadress." };
  const ip = clientIp(new Request("http://x", { headers: await headers() }));
  if (!perIp.take(ip).ok || !perAdress.take(epost.toLowerCase()).ok) return { fel: "För många försök. Vänta en stund och försök igen." };
  let user = await anvandareMedEpost(epost);
  // Den första administratören (FORSTA_ADMIN) finns inte än, eller har ingen roll, när den ber om sin första länk.
  const forsta = (await vantandeBolag(epost)).length > 0;
  if (!user && forsta) user = await skapaAnvandare({ email: epost });
  if (!user || user.status !== "aktiv" || (!forsta && !(await medlemskap(user.id)).length)) return { skickad: true };
  const nyckel = await skapaLank(user.id, till);
  const url = `${SITE}/konto/lank?${new URLSearchParams({ nyckel })}`;
  const res = await skicka(inloggningsmejl(user.email, url));
  await logga({ userId: user.id, companyId: null, action: "inloggningslank", detail: { skickad: res.sent } });
  if (!res.sent && res.reason === "not_configured" && process.env.NODE_ENV !== "production") return { skickad: true, utveckling: url };
  return { skickad: true };
}

/** Knappen på länkens sida: använder länken och loggar in. */
export async function loggaInMedLank(form: FormData) {
  const lank = await anvandLank(String(form.get("nyckel") ?? ""));
  if (!lank) redirect(`/konto/lank?ogiltig=1`);
  await geForstaAdmin(lank.userId);
  const m = await medlemskap(lank.userId);
  const company = m.length === 1 ? m[0].companyId : null;
  const s = await skapaSession(lank.userId, "lank", company);
  await sattSessionskaka(s.id, s.expiresAt);
  await logga({ userId: lank.userId, companyId: company, action: "inloggning", detail: { via: "lank" } });
  redirect(efterInloggning({ company: company ? { id: company, name: "" } : null, memberships: m }, lank.next));
}

/** Väljer bolag i sessionen. */
export async function valjBolag(form: FormData) {
  const id = await sessionsId();
  if (!id) redirect(LOGIN_SIDA);
  const bolag = String(form.get("bolag") ?? "");
  const till = intern(form.get("till"));
  const inne = await inloggning(id);
  if (!inne || !(await bytBolag(id, bolag))) redirect("/konto/valj-bolag");
  await logga({ userId: inne.user.id, companyId: bolag, action: "bolag", detail: { fran: inne.company?.id ?? null } });
  const m = inne.memberships.find((x) => x.companyId === bolag);
  redirect(till ?? hemFor(m?.role, m?.behorigheter));
}

export async function loggaUt() {
  const id = await sessionsId();
  if (id) {
    const inne = await inloggning(id).catch(() => null);
    await avslutaSession(id);
    if (inne) await logga({ userId: inne.user.id, companyId: inne.company?.id ?? null, action: "utloggning" });
  }
  await rensaSessionskaka();
  redirect(LOGIN_SIDA);
}
