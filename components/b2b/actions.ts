"use server";

import { revalidatePath } from "next/cache";
import { mejlaBestallaren, mejlaVantar } from "@/lib/b2b/besked";
import { skickaOrder } from "@/lib/b2b/flode";
import { type Insyn, insynFor, kanalFor } from "@/lib/b2b/insyn";
import { type Mottagare, PrislistaFel, sparaKundprislista, taBortKundprislista } from "@/lib/b2b/kundpris";
import { avbrytOrder, B2bError, type B2bStatus, bekrafta, type Brist, BristFel, farAndra, godkannOrder, hamtaOrder, type Leverans, nekaOrder, type OrderRad, sattPris, skickaIgen, sparaUtkast, sparaVillkor } from "@/lib/b2b/order";
import { textUrListfil } from "@/lib/b2b/listfil";
import { provaNamnen, namnnyckel } from "@/lib/b2b/namn";
import { isEfterSkickad, rensaSparning, uppdateraStatus } from "@/lib/b2b/status";
import { type Behorig, behorig, behorigPersonal, far } from "@/lib/konto/atkomst";
import { anvandarensTillatna, giltigEpost, logga } from "@/lib/konto/repo";
import { egenMedSku } from "@/lib/egna/lager";
import { catalogProduct } from "@/lib/poc/catalog";

/**
 * Beställningarnas serveråtgärder, samma för personalen (Crafts dashboard) och portalen (säljare, partner och
 * klubbar). Behörigheten, klubbspärren och insynen (lib/b2b/insyn.ts) kontrolleras här, varje gång.
 */

export type B2bSvar = { ok: true; id: string; status: B2bStatus } | { fel: string; /** Utkastet som ändå sparades, så att nästa försök fortsätter på det. */ id?: string; /** Lagret räcker inte: raderna att godta innan ordern bekräftas. */ brister?: Brist[] };

const CRAFTS = "/newwave/craft/bestallningar";

async function klubbOk(v: Behorig, clubId: string) {
  return (await anvandarensTillatna({ userId: v.userId, companyId: v.companyId, roll: v.roll }, [clubId])).length === 1;
}

const svar = (e: unknown): { fel: string; brister?: Brist[] } => {
  if (e instanceof BristFel) return { fel: e.message, brister: e.brister };
  if (e instanceof B2bError) return { fel: e.message };
  console.error("b2b", e instanceof Error ? e.message : e);
  return { fel: "Det gick inte just nu. Försök igen." };
};

/**
 * Sparar ordern, och bekräftar den när `bekrafta` är satt. `godtaBrist`: beställaren har sett att lagret inte räcker och
 * vill beställa ändå. `kundId`: företaget bakom ordern, som bara personalen och säljaren väljer; en partners eller
 * klubbs order hör alltid till det egna företaget.
 */
export async function sparaBestallning(p: { id?: string; clubId: string; rader: OrderRad[]; leverans?: Partial<Leverans>; referens?: string; notering?: string; kundId?: string | null; bekrafta?: boolean; godtaBrist?: boolean; sida: string }): Promise<B2bSvar> {
  const v = await behorig("bestalla", p.sida);
  if (!(await klubbOk(v, p.clubId))) return { fel: "Klubben hör inte till dina klubbar." };
  let sparad: string | undefined;
  if (!Array.isArray(p.rader)) return { fel: "Lägg till minst en produkt." };
  const rader = p.rader.map((r) => ({ clubProductId: String(r.clubProductId), ...(r.size ? { size: String(r.size) } : {}), qty: Number(r.qty), ...(r.namn ? { namn: String(r.namn).slice(0, 60) } : {}), ...(r.nummer ? { nummer: String(r.nummer).slice(0, 6) } : {}), ...(r.text ? { text: String(r.text).slice(0, 400) } : {}) }));
  try {
    const insyn = await insynFor(v);
    const eget = insyn && insyn.roll !== "saljare";
    const { order } = await sparaUtkast({ id: p.id, companyId: v.companyId, clubId: p.clubId, kanal: kanalFor(v.roll), anvandare: v.userId, kundId: eget ? (p.id ? undefined : insyn.kundId) : p.kundId, insyn, rader, leverans: p.leverans, referens: p.referens, notering: p.notering });
    sparad = order.id;
    if (!p.bekrafta) return { ok: true, id: order.id, status: order.status };
    // Personalen bekräftar sina egna ordrar direkt, och en kunds order när den får godkänna.
    const direkt = !insyn && (order.kanal === "personal" || far(v, "godkanna"));
    const b = await bekrafta(order.id, v.companyId, v.userId, { insyn, godtaBrist: p.godtaBrist === true, direkt });
    if (b.status === "att_godkanna") {
      const o = await hamtaOrder(order.id, v.companyId);
      if (o) await mejlaVantar(o);
    }
    revalidatePath(p.sida);
    return { ok: true, id: order.id, status: b.status };
  } catch (e) {
    return { ...svar(e), ...(sparad ? { id: sparad } : {}) };
  }
}

/** Lagets lista ur en fil (Excel eller CSV), som text med en rad per person. */
export async function lasLagfil(form: FormData, sida: string): Promise<{ text: string } | { fel: string }> {
  await behorig("bestalla", sida);
  const fil = form.get("fil");
  if (!(fil instanceof File) || !fil.size) return { fel: "Välj en fil." };
  return textUrListfil(fil.name, Buffer.from(await fil.arrayBuffer().catch(() => new ArrayBuffer(0))));
}

/** Prövar lagets namn och nummer, eller egna texter, på en av klubbens produkter: felet per rad, eller null. */
export async function provaLaget(p: { clubId: string; clubProductId: string; rader: { namn: string; nummer: string; text?: string }[]; sida: string }): Promise<{ rader: (string | null)[] } | { fel: string }> {
  const v = await behorig("bestalla", p.sida);
  if (!(await klubbOk(v, p.clubId))) return { fel: "Klubben hör inte till dina klubbar." };
  if (!Array.isArray(p.rader) || p.rader.length > 400) return { fel: "Högst 400 rader per order." };
  const rader = p.rader.map((r) => ({ clubProductId: String(p.clubProductId), namn: String(r.namn ?? "").slice(0, 60), nummer: String(r.nummer ?? "").slice(0, 6), ...(r.text ? { text: String(r.text).slice(0, 400) } : {}) }));
  try {
    const prov = await provaNamnen(v.companyId, p.clubId, rader);
    return { rader: rader.map((r) => { const k = prov.get(namnnyckel(r)); return k?.ok ? null : (k?.fel ?? "Produkten finns inte i klubbens sortiment."); }) };
  } catch (e) {
    return svar(e);
  }
}

async function mejlaKunden(id: string, companyId: string) {
  const o = await hamtaOrder(id, companyId);
  if (o) await mejlaBestallaren(o);
}

/** Personalen godkänner en klubbs eller partners order. */
export async function godkannBestallning(id: string, sida: string): Promise<B2bSvar> {
  const v = await behorigPersonal("godkanna", sida);
  try {
    await godkannOrder(id, v.companyId, v.userId);
    await mejlaKunden(id, v.companyId);
    revalidatePath(sida);
    return { ok: true, id, status: "bekraftad" };
  } catch (e) {
    return svar(e);
  }
}

/** Personalen skickar tillbaka en order med det som ska rättas. */
export async function nekaBestallning(id: string, skal: string, sida: string): Promise<B2bSvar> {
  const v = await behorigPersonal("godkanna", sida);
  try {
    await nekaOrder(id, v.companyId, v.userId, String(skal));
    await mejlaKunden(id, v.companyId);
    revalidatePath(sida);
    return { ok: true, id, status: "nekad" };
  } catch (e) {
    return svar(e);
  }
}

/** Får ordern avbrytas härifrån? Personalen innan den skickats, beställaren (och företaget) innan den är godkänd. */
function farAvbryta(o: { status: B2bStatus; skapadAv: string; kundId?: string }, insyn: Insyn | undefined) {
  if (!insyn) return ["utkast", "att_godkanna", "nekad", "bekraftad", "avvikelse"].includes(o.status);
  return o.status === "att_godkanna" ? farAndra({ ...o, status: "utkast" }, insyn) : farAndra(o, insyn);
}

export async function avbrytBestallning(id: string, skal: string, sida: string): Promise<B2bSvar> {
  const v = await behorig(["bestalla", "order", "godkanna"], sida);
  const insyn = await insynFor(v);
  const o = await hamtaOrder(id, v.companyId, insyn);
  if (!o) return { fel: "Ordern finns inte." };
  if (!farAvbryta(o, insyn)) return { fel: insyn ? "Ordern går inte att avbryta härifrån. Kontakta oss." : "Ordern går inte att avbryta längre." };
  try {
    await avbrytOrder(id, v.companyId, skal, v.userId);
    if (!insyn) await mejlaKunden(id, v.companyId);
    revalidatePath(sida);
    return { ok: true, id, status: "avbruten" };
  } catch (e) {
    return svar(e);
  }
}

/** Skickar en bekräftad order till New Waves orderflöde nu, i stället för vid schemats nästa körning. */
export async function skickaBestallning(id: string, sida: string): Promise<B2bSvar | { vantar: string }> {
  const v = await behorigPersonal("order", sida);
  try {
    // En order som orderflödet nekat och som inte behöver ändras läggs tillbaka i kön.
    if ((await hamtaOrder(id, v.companyId))?.status === "avvikelse") await skickaIgen(id, v.companyId, v.userId);
    const r = await skickaOrder(id, v.companyId, fetch, v.userId);
    revalidatePath(sida);
    if (r.status === "vantar") return { vantar: r.text ?? "Ordern väntar." };
    return r.status === "skickad" ? { ok: true, id, status: "skickad" } : { fel: r.text ?? "Orderflödet sa nej." };
  } catch (e) {
    return svar(e);
  }
}

/** Personalen sätter orderns läge för hand, med spårning: när New Wave inte skickar beskeden själva. */
export async function sattLage(id: string, p: { status: string; text?: string; referens?: string; transportor?: string; nummer?: string; lank?: string }, sida: string): Promise<B2bSvar> {
  const v = await behorigPersonal("order", sida);
  if (!isEfterSkickad(p.status)) return { fel: "Välj ett läge." };
  const sparning = rensaSparning(p);
  if (p.lank?.trim() && !sparning.lank) return { fel: "Länken ska börja med https://." };
  try {
    const r = await uppdateraStatus({ id, companyId: v.companyId, status: p.status, text: p.text, referens: p.referens, sparning, kalla: "person", av: v.userId });
    revalidatePath(sida);
    return { ok: true, id, status: r.status };
  } catch (e) {
    return svar(e);
  }
}

// ── Priserna och villkoren ──────────────────────────────────────────────────

export type PrisAndring = { sku: string; /** null tar bort priset ur prislistan. */ pris: number | null; minQty: number };
type Klart = { ok: true } | { fel: string };

/** Artikeln ska finnas och inte vara ett annat bolags egna produkt (lib/egna), och priset och antalet vara rimliga. */
const ogiltigt = (companyId: string) => (a: PrisAndring) => !catalogProduct(a.sku) || (egenMedSku(a.sku)?.companyId ?? companyId) !== companyId || (a.pris !== null && !(a.pris > 0 && a.pris <= 100_000)) || !(Number.isInteger(a.minQty) && a.minQty >= 1 && a.minQty <= 10_000);

/** Sparar bolagets prislista (krav 11.2): administratören sätter à-priset och minsta antal per artikel. */
export async function sparaPriser(andringar: PrisAndring[], sida: string): Promise<Klart> {
  const v = await behorigPersonal("anvandare", sida);
  if (!Array.isArray(andringar) || !andringar.length || andringar.length > 500) return { fel: "Inget att spara." };
  const ogiltig = andringar.find(ogiltigt(v.companyId));
  if (ogiltig) return { fel: `Kontrollera priset och minsta antal för ${ogiltig.sku}.` };
  try {
    for (const a of andringar) await sattPris(v.companyId, a.sku, a.pris, a.minQty);
    await logga({ userId: v.userId, companyId: v.companyId, action: "prislista", detail: { antal: andringar.length } });
    revalidatePath(sida);
    return { ok: true };
  } catch (e) {
    return svar(e);
  }
}

/** Sparar en kundprislista med sina priser och mottagare (kunder och klubbar). `rabatt` i procent. */
export async function sparaKundpriser(p: { id?: string | null; namn: string; rabatt: number; priser: { sku: string; pris: number; minQty: number }[]; mottagare: Mottagare[] }): Promise<{ ok: true; id: string } | { fel: string }> {
  const v = await behorigPersonal("anvandare", `${CRAFTS}/priser/kunder`);
  if (!Array.isArray(p.priser) || p.priser.length > 500 || !Array.isArray(p.mottagare) || p.mottagare.length > 2000) return { fel: "Inget att spara." };
  const ogiltig = p.priser.find(ogiltigt(v.companyId));
  if (ogiltig) return { fel: `Kontrollera priset och minsta antal för ${ogiltig.sku}.` };
  try {
    const id = await sparaKundprislista({ id: p.id, companyId: v.companyId, namn: String(p.namn), rabatt: Number(p.rabatt) / 100, priser: p.priser, mottagare: p.mottagare.filter((m) => /^[A-Za-z0-9_-]{1,80}$/.test(m.id)), av: v.userId });
    await logga({ userId: v.userId, companyId: v.companyId, action: "kundpriser", target: id, detail: { namn: String(p.namn).slice(0, 120), mottagare: p.mottagare.length } });
    revalidatePath(`${CRAFTS}/priser/kunder`);
    return { ok: true, id };
  } catch (e) {
    return e instanceof PrislistaFel ? { fel: e.message } : svar(e);
  }
}

export async function raderaKundpriser(id: string): Promise<Klart> {
  const v = await behorigPersonal("anvandare", `${CRAFTS}/priser/kunder`);
  await taBortKundprislista(String(id), v.companyId);
  await logga({ userId: v.userId, companyId: v.companyId, action: "kundpriser-borttagna", target: String(id) });
  revalidatePath(`${CRAFTS}/priser/kunder`);
  return { ok: true };
}

/** Bolagets villkor: texten i sammanställningen, minsta antal, rabatten, godkännandet och beskeden. */
export async function sparaBolagetsVillkor(p: { villkor: string; minQty: number; rabatt: number; godkannOver: number; beskedEpost: string; mejlaKund: boolean }): Promise<Klart> {
  const v = await behorigPersonal("anvandare", `${CRAFTS}/priser/villkor`);
  const text = String(p.villkor).trim();
  const adresser = String(p.beskedEpost).split(/[\s,;]+/).filter(Boolean);
  if (!text) return { fel: "Skriv villkoren." };
  const fel = adresser.find((a) => !giltigEpost(a));
  if (fel) return { fel: `${fel} är ingen e-postadress.` };
  if (!(p.rabatt >= 0 && p.rabatt < 100)) return { fel: "Rabatten ska vara 0–99 %." };
  try {
    await sparaVillkor(v.companyId, { villkor: text, minQty: Number(p.minQty), rabatt: Math.round(Number(p.rabatt) * 100) / 10_000, godkannOver: Number(p.godkannOver), beskedEpost: adresser.join(", "), mejlaKund: p.mejlaKund === true });
    await logga({ userId: v.userId, companyId: v.companyId, action: "villkor" });
    revalidatePath(`${CRAFTS}/priser/villkor`);
    return { ok: true };
  } catch (e) {
    return svar(e);
  }
}
