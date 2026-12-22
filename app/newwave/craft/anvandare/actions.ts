"use server";

import { revalidatePath } from "next/cache";
import { egenAiKontakt, klarAnmalan, markningFor, sattAiKontakt, sattBolagsMarkning } from "@/lib/ai/bolag";
import { isAiFunktion, rensaMarkning, sattAiFunktion, sattAiLage } from "@/lib/ai/lage";
import { inbjudan, skicka } from "@/lib/konto/epost";
import { anvandare, bolagetsAnvandare, giltigEpost, logga, sattAnvandarensKlubbar, sattEntraRoll, sattRoll, skapaAnvandare, skapaLank, taBortEntraRoll, taBortUrBolag } from "@/lib/konto/repo";
import { isRoll, type Roll } from "@/lib/konto/roller";
import { HEM, kravBehorighet } from "@/lib/konto/session";
import { SITE } from "@/lib/newwave/site";

const SIDA = "/newwave/craft/anvandare";
/** Inbjudan gäller i sju dagar. */
const INBJUDAN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type Svar = { ok: string; utveckling?: string } | { fel: string } | null;

/** Får rollen ändras eller användaren tas bort utan att bolaget blir utan administratör? */
async function sistaAdmin(companyId: string, userId: string, nyRoll: Roll | null) {
  const alla = await bolagetsAnvandare(companyId);
  const admins = alla.filter((u) => u.role === "admin" && u.status === "aktiv");
  return nyRoll !== "admin" && admins.length === 1 && admins[0].id === userId;
}

export async function bjudIn(_prev: Svar, form: FormData): Promise<Svar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  const epost = String(form.get("epost") ?? "").trim();
  const namn = String(form.get("namn") ?? "").trim();
  const roll = String(form.get("roll") ?? "");
  if (!giltigEpost(epost)) return { fel: "Skriv en e-postadress." };
  if (!isRoll(roll)) return { fel: "Välj en roll." };
  const user = await skapaAnvandare({ email: epost, name: namn });
  await sattRoll(user.id, inne.company.id, roll, "manuell");
  const nyckel = await skapaLank(user.id, HEM, INBJUDAN_TTL_MS);
  const url = `${SITE}/konto/lank?${new URLSearchParams({ nyckel })}`;
  const res = await skicka(inbjudan(user.email, url, inne.company.name, inne.user.name || inne.user.email));
  await logga({ userId: inne.user.id, companyId: inne.company.id, action: "inbjudan", target: user.id, detail: { roll, skickad: res.sent } });
  revalidatePath(SIDA);
  if (!res.sent && res.reason === "not_configured" && process.env.NODE_ENV !== "production") return { ok: `${user.email} är inbjuden.`, utveckling: url };
  if (!res.sent) return { fel: `${user.email} har fått rollen, men mejlet gick inte iväg. Be personen logga in med sin e-post.` };
  return { ok: `En inbjudan har skickats till ${user.email}.` };
}

export async function andraRoll(_prev: Svar, form: FormData): Promise<Svar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  const userId = String(form.get("anvandare") ?? "");
  const roll = String(form.get("roll") ?? "");
  if (!isRoll(roll)) return { fel: "Okänd roll." };
  const ar = (await bolagetsAnvandare(inne.company.id)).find((u) => u.id === userId);
  if (!ar) return { fel: "Användaren finns inte i bolaget." };
  if (await sistaAdmin(inne.company.id, userId, roll)) return { fel: "Bolaget måste ha minst en administratör." };
  await sattRoll(userId, inne.company.id, roll, "manuell");
  await logga({ userId: inne.user.id, companyId: inne.company.id, action: "roll", target: userId, detail: { fran: ar.role, till: roll } });
  revalidatePath(SIDA);
  return { ok: "Rollen är ändrad." };
}

export async function taBort(_prev: Svar, form: FormData): Promise<Svar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  const userId = String(form.get("anvandare") ?? "");
  const ar = (await bolagetsAnvandare(inne.company.id)).find((u) => u.id === userId);
  if (!ar) return { fel: "Användaren finns inte i bolaget." };
  if (await sistaAdmin(inne.company.id, userId, null)) return { fel: "Bolaget måste ha minst en administratör." };
  await taBortUrBolag(userId, inne.company.id);
  await logga({ userId: inne.user.id, companyId: inne.company.id, action: "borttagen", target: userId, detail: { email: (await anvandare(userId))?.email ?? null } });
  revalidatePath(SIDA);
  return { ok: `${ar.email} är borttagen ur ${inne.company.name}.` };
}

export async function sparaEntra(_prev: Svar, form: FormData): Promise<Svar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  const varde = String(form.get("varde") ?? "").trim();
  const roll = String(form.get("roll") ?? "");
  if (!/^[A-Za-z0-9._-]{3,100}$/.test(varde)) return { fel: "Skriv gruppens id eller approllens värde." };
  if (!isRoll(roll)) return { fel: "Välj en roll." };
  if (!(await sattEntraRoll(varde, inne.company.id, roll))) return { fel: "Värdet är redan kopplat till ett annat bolag." };
  await logga({ userId: inne.user.id, companyId: inne.company.id, action: "entra", target: varde, detail: { roll } });
  revalidatePath(SIDA);
  return { ok: "Kopplingen är sparad. Den gäller vid nästa inloggning." };
}

export async function taBortEntra(_prev: Svar, form: FormData): Promise<Svar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  const varde = String(form.get("varde") ?? "");
  await taBortEntraRoll(varde, inne.company.id);
  await logga({ userId: inne.user.id, companyId: inne.company.id, action: "entra-borttagen", target: varde });
  revalidatePath(SIDA);
  return { ok: "Kopplingen är borttagen." };
}

/** Klubbarna en säljare, partner eller klubbanvändare når (lib/konto/roller.ts KLUBBSPARR). */
export async function sattKlubbar(_prev: Svar, form: FormData): Promise<Svar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  const userId = String(form.get("anvandare") ?? "");
  if (!(await bolagetsAnvandare(inne.company.id)).some((u) => u.id === userId)) return { fel: "Användaren finns inte i bolaget." };
  const klubbar = form
    .getAll("klubb")
    .map(String)
    .filter((c) => /^[a-z0-9-]{1,80}$/.test(c))
    .slice(0, 2000);
  await sattAnvandarensKlubbar(userId, inne.company.id, klubbar);
  await logga({ userId: inne.user.id, companyId: inne.company.id, action: "klubbar", target: userId, detail: { antal: klubbar.length } });
  revalidatePath(SIDA);
  return { ok: `${klubbar.length} ${klubbar.length === 1 ? "klubb" : "klubbar"} kopplade.` };
}

/** AI-omkopplaren (lib/ai/lage.ts): AI på eller av för hela plattformen. */
export async function sattAi(pa: boolean): Promise<Svar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  await sattAiLage(pa, { userId: inne.user.id, companyId: inne.company.id });
  revalidatePath(SIDA);
  return { ok: pa ? "AI är påslagen." : "AI är avstängd." };
}

/** En AI-funktion på eller av (leverantörssvaret 5.1.3). */
export async function sattAiFunk(funktion: string, pa: boolean): Promise<Svar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  if (!isAiFunktion(funktion)) return { fel: "Okänd funktion." };
  await sattAiFunktion(funktion, pa, { userId: inne.user.id, companyId: inne.company.id });
  revalidatePath(SIDA);
  return { ok: "Sparat." };
}

/** Bolagets märkning av AI-bilder: texten, ikonen och placeringen (leverantörssvaret 5.2.5), och adressen för frågor om AI. */
export async function sparaMarkning(_prev: Svar, form: FormData): Promise<Svar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  const kontakt = String(form.get("kontakt") ?? "").trim();
  if (kontakt && !giltigEpost(kontakt)) return { fel: "Skriv en e-postadress, eller lämna fältet tomt." };
  // Bara det som ändrats sparas och loggas: den som byter adressen byter inte märkningen.
  const ny = rensaMarkning({ text: String(form.get("text") ?? ""), ikon: form.get("ikon") === "1", placering: form.get("placering") === "under" ? "under" : "i" });
  const [nu, nuKontakt] = await Promise.all([markningFor(inne.company.id), egenAiKontakt(inne.company.id)]);
  if (ny.text !== nu.text || ny.ikon !== nu.ikon || ny.placering !== nu.placering) await sattBolagsMarkning(inne.company.id, ny, inne.user.id);
  if (kontakt !== (nuKontakt ?? "")) await sattAiKontakt(inne.company.id, kontakt, inne.user.id);
  revalidatePath(SIDA);
  return { ok: "Sparat. Bilderna märks om när de hämtas nästa gång." };
}

/** En anmälan om AI är åtgärdad, eller öppnas igen. */
export async function sattAnmalanKlar(id: string, klar: boolean): Promise<Svar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  if (!(await klarAnmalan(inne.company.id, id, klar, inne.user.id))) return { fel: "Anmälan finns inte." };
  revalidatePath(SIDA);
  return { ok: klar ? "Klar." : "Öppen igen." };
}
