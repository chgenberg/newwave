import { orderbesked } from "@/lib/konto/epost";
import { anvandare, bolagetsAnvandare, giltigEpost } from "@/lib/konto/repo";
import { arKlubbsparr } from "@/lib/konto/roller";
import { mailConfigured, sendMail } from "@/lib/mail";
import { SITE } from "@/lib/newwave/site";
import type { B2bOrder } from "./order";
import { baraEgna } from "./plagg";

/**
 * Beskeden om ordrar som mejl. I appen syns de alltid: i menyn, på översikten och i portalen. Mejlen går bara ut när
 * mejltjänsten är inställd (RESEND_API_KEY): till dem som får godkänna när en order väntar, och – om bolaget har slagit
 * på det (`mejlaKund`, av från början) – till beställaren när ordern godkänns, nekas, skickas eller levereras. Ett mejl
 * som inte går iväg stoppar aldrig ordern.
 */

const adresser = (s: string) => s.split(/[\s,;]+/).filter((a) => a && giltigEpost(a)).map((a) => a.toLowerCase());

/** De som får besked när en order väntar: alla i bolaget som får godkänna, och adresserna i villkoren. */
export async function vantarMottagare(companyId: string, beskedEpost: string): Promise<string[]> {
  const personal = (await bolagetsAnvandare(companyId)).filter((u) => u.status === "aktiv" && !arKlubbsparr(u.role) && u.behorigheter.includes("godkanna"));
  return [...new Set([...personal.map((u) => u.email.toLowerCase()), ...adresser(beskedEpost)])];
}

async function skicka(to: string[], rubrik: string, text: string, url: string, nyckel: string) {
  if (!to.length || !mailConfigured()) return 0;
  let n = 0;
  // Ett mejl per mottagare, så att ingen ser de andras adresser.
  for (const adress of to) {
    const r = await sendMail({ ...orderbesked(adress, rubrik, text, url), idempotencyKey: `${nyckel}-${adress}`.slice(0, 250) }).catch(() => null);
    if (r?.sent) n++;
    else console.error("b2b/besked", nyckel, r && !r.sent ? (r.error ?? r.reason) : "fel");
  }
  return n;
}

/** En order väntar på godkännande. */
export async function mejlaVantar(o: B2bOrder): Promise<number> {
  try {
    if (!mailConfigured()) return 0;
    const { villkor } = await import("./order");
    const to = await vantarMottagare(o.companyId, (await villkor(o.companyId)).beskedEpost);
    const antal = o.rader.reduce((s, r) => s + r.qty, 0);
    return await skicka(to, `${o.number} väntar på godkännande`, `${o.kund ?? o.clubName} har beställt ${antal} st till ${o.clubName}.`, `${SITE}/newwave/craft/bestallningar/${o.id}`, `b2b-vantar-${o.number}-${o.bekraftadAt ?? ""}`);
  } catch (e) {
    console.error("b2b/besked", o.number, e instanceof Error ? e.message : e);
    return 0;
  }
}

const KUND: Partial<Record<B2bOrder["status"], (o: B2bOrder) => [string, string]>> = {
  bekraftad: (o) => [`${o.number} är godkänd`, `Beställningen till ${o.clubName} är godkänd.`],
  nekad: (o) => [`${o.number} behöver rättas`, `${o.avvikelse ?? "Öppna ordern och rätta den."}`],
  skickad: (o) => [`${o.number} är skickad${baraEgna(o) ? "" : " till New Wave"}`, `Beställningen till ${o.clubName} är mottagen och behandlas.`],
  pa_vag: (o) => [`${o.number} är på väg`, [`Beställningen till ${o.clubName} är på väg.`, [o.sparning.transportor, o.sparning.nummer].filter(Boolean).join(" ")].filter(Boolean).join(" ")],
  levererad: (o) => [`${o.number} är levererad`, `Beställningen till ${o.clubName} är levererad.`],
  avbruten: (o) => [`${o.number} är avbruten`, o.avvikelse ?? `Beställningen till ${o.clubName} är avbruten.`],
};

/** Ordern har fått ett nytt läge: besked till den som beställde, om bolaget har slagit på det. */
export async function mejlaBestallaren(o: B2bOrder): Promise<number> {
  try {
    const f = KUND[o.status];
    if (!f || o.kanal === "personal" || !mailConfigured()) return 0;
    const { villkor } = await import("./order");
    if (!(await villkor(o.companyId)).mejlaKund) return 0;
    const u = await anvandare(o.skapadAv);
    if (!u || u.status !== "aktiv") return 0;
    const [rubrik, text] = f(o);
    return await skicka([u.email], rubrik, text, `${SITE}/portal/ordrar/${o.id}`, `b2b-${o.status}-${o.number}-${o.updatedAt}`);
  } catch (e) {
    console.error("b2b/besked", o.number, e instanceof Error ? e.message : e);
    return 0;
  }
}
