"use server";

import { revalidatePath } from "next/cache";
import { egenAiKontakt, klarAnmalan, markningFor, sattAiKontakt, sattBolagsMarkning } from "@/lib/ai/bolag";
import { isAiFunktion, rensaMarkning, sattAiFunktion, sattAiGodkand, sattAiLage } from "@/lib/ai/lage";
import { giltigEpost } from "@/lib/konto/repo";
import { kravBehorighet } from "@/lib/konto/session";

const SIDA = "/newwave/craft/ai";
export type AiSvar = { ok: string } | { fel: string } | null;

/** En ändring av AI:n görs alltid av en administratör med eget konto, så att händelseloggen säger vem. */
const administratoren = async () => {
  const inne = await kravBehorighet("anvandare", SIDA);
  return { userId: inne.user.id, companyId: inne.company.id };
};

export async function sattAi(pa: boolean): Promise<AiSvar> {
  await sattAiLage(pa === true, await administratoren());
  revalidatePath(SIDA);
  return { ok: pa ? "AI är påslagen." : "AI är avstängd." };
}

export async function sattAiFunk(funktion: string, pa: boolean): Promise<AiSvar> {
  const vem = await administratoren();
  if (!isAiFunktion(funktion)) return { fel: "Okänd funktion." };
  await sattAiFunktion(funktion, pa === true, vem);
  revalidatePath(SIDA);
  return { ok: "Sparat." };
}

/** Vem hos New Wave som har godkänt funktionen, riskklassen och villkoren (AI-riktlinjerna §7 och §12). Tomt namn tar bort uppgiften. */
export async function sparaGodkand(funktion: string, _prev: AiSvar, form: FormData): Promise<AiSvar> {
  const vem = await administratoren();
  if (!isAiFunktion(funktion)) return { fel: "Okänd funktion." };
  const falt = (n: string) => String(form.get(n) ?? "");
  if (!falt("av").trim() && (falt("risk") || falt("villkor").trim())) return { fel: "Skriv vem som godkänt." };
  await sattAiGodkand(funktion, { av: falt("av"), risk: falt("risk"), villkor: falt("villkor") }, vem);
  revalidatePath(SIDA);
  return { ok: "Sparat." };
}

/** Märkningen av AI-bilderna, och adressen för frågor om AI. Tom adress = serverns (AI_KONTAKT). */
export async function sparaMarkning(_prev: AiSvar, form: FormData): Promise<AiSvar> {
  const vem = await administratoren();
  const kontakt = String(form.get("kontakt") ?? "").trim();
  if (kontakt && !giltigEpost(kontakt)) return { fel: "Skriv en e-postadress, eller lämna fältet tomt." };
  // Bara det som ändrats sparas och loggas: den som byter adressen byter inte märkningen.
  const ny = rensaMarkning({ text: String(form.get("text") ?? ""), ikon: form.get("ikon") === "1", placering: form.get("placering") === "under" ? "under" : "i" });
  const [nu, nuKontakt] = await Promise.all([markningFor(vem.companyId), egenAiKontakt(vem.companyId)]);
  if (ny.text !== nu.text || ny.ikon !== nu.ikon || ny.placering !== nu.placering) await sattBolagsMarkning(vem.companyId, ny, vem.userId);
  if (kontakt !== (nuKontakt ?? "")) await sattAiKontakt(vem.companyId, kontakt, vem.userId);
  revalidatePath(SIDA);
  return { ok: "Sparat. Bilderna märks om när de hämtas nästa gång." };
}

export async function sattAnmalanKlar(id: string, klar: boolean): Promise<AiSvar> {
  const vem = await administratoren();
  if (!(await klarAnmalan(vem.companyId, id, klar, vem.userId))) return { fel: "Anmälan finns inte." };
  revalidatePath(SIDA);
  return { ok: klar ? "Klar." : "Öppen igen." };
}
