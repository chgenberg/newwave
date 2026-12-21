"use server";

import { revalidatePath } from "next/cache";
import { catalogProduct } from "@/lib/poc/catalog";
import { avbrytOrder, B2bError, type B2bStatus, bekrafta, godkannOrder, hamtaOrder, sattPris, type Kanal, type Leverans, type OrderRad, type Sammanstallning, sparaUtkast } from "@/lib/b2b/order";
import { skickaOrder } from "@/lib/b2b/flode";
import { type Behorig, behorig } from "@/lib/konto/atkomst";
import { anvandarensKlubbar, anvandarensTillatna } from "@/lib/konto/repo";
import { arKlubbsparr, kan, type Roll } from "@/lib/konto/roller";

/**
 * Beställningarnas serveråtgärder, samma för personalen (Crafts dashboard) och portalen (säljare, partner och
 * klubbar). Behörigheten och klubbspärren kontrolleras här, varje gång: den som har klubbspärr når bara sina klubbar.
 */

export type B2bSvar = { ok: true; id: string; status: B2bStatus; sammanstallning?: Sammanstallning } | { fel: string; /** Utkastet som ändå sparades, så att nästa försök fortsätter på det. */ id?: string };

const kanalFor = (roll: Roll | null): Kanal => (roll === "klubb" ? "klubb" : roll === "partner" || roll === "saljare" ? "partner" : "personal");

async function klubbOk(v: Behorig, clubId: string) {
  return (await anvandarensTillatna({ userId: v.userId, companyId: v.companyId, roll: v.roll }, [clubId])).length === 1;
}

/** Klubbspärren som listan för en hämtning: undefined för personalen (alla bolagets klubbar). */
async function sparr(v: Behorig) {
  return arKlubbsparr(v.roll) ? anvandarensKlubbar(v.userId, v.companyId) : undefined;
}

const svar = (e: unknown): B2bSvar => {
  if (e instanceof B2bError) return { fel: e.message };
  console.error("b2b", e instanceof Error ? e.message : e);
  return { fel: "Det gick inte just nu. Försök igen." };
};

export async function sparaBestallning(p: { id?: string; clubId: string; rader: OrderRad[]; leverans?: Partial<Leverans>; referens?: string; notering?: string; bekrafta?: boolean; sida: string }): Promise<B2bSvar> {
  const v = await behorig("bestalla", p.sida);
  if (!(await klubbOk(v, p.clubId))) return { fel: "Klubben hör inte till dina klubbar." };
  let sparad: string | undefined;
  try {
    const { order, sammanstallning } = await sparaUtkast({ id: p.id, companyId: v.companyId, clubId: p.clubId, kanal: kanalFor(v.roll), anvandare: v.userId, rader: p.rader, leverans: p.leverans, referens: p.referens, notering: p.notering });
    sparad = order.id;
    if (!p.bekrafta) return { ok: true, id: order.id, status: order.status, sammanstallning };
    const b = await bekrafta(order.id, v.companyId, v.userId);
    revalidatePath(p.sida);
    return { ok: true, id: order.id, status: b.status, sammanstallning: b.sammanstallning };
  } catch (e) {
    return { ...svar(e), ...(sparad ? { id: sparad } : {}) } as B2bSvar;
  }
}

/** Personalen godkänner en klubbs eller partners order. */
export async function godkannBestallning(id: string, sida: string): Promise<B2bSvar> {
  const v = await behorig("order", sida);
  if (arKlubbsparr(v.roll)) return { fel: "Bara personalen godkänner ordrar." };
  try {
    await godkannOrder(id, v.companyId, v.userId);
    revalidatePath(sida);
    return { ok: true, id, status: "bekraftad" };
  } catch (e) {
    return svar(e);
  }
}

/** Avbryter en order: personalen alla som inte har skickats, den med klubbspärr bara sina egna innan de är godkända. */
export async function avbrytBestallning(id: string, skal: string, sida: string): Promise<B2bSvar> {
  const v = await behorig("bestalla", sida);
  const o = await hamtaOrder(id, v.companyId, await sparr(v));
  if (!o) return { fel: "Ordern finns inte." };
  if (arKlubbsparr(v.roll) && (o.skapadAv !== v.userId || !["utkast", "att_godkanna"].includes(o.status))) return { fel: "Ordern går inte att avbryta härifrån. Kontakta oss." };
  try {
    await avbrytOrder(id, v.companyId, skal);
    revalidatePath(sida);
    return { ok: true, id, status: "avbruten" };
  } catch (e) {
    return svar(e);
  }
}

/** Skickar en bekräftad order till New Waves orderflöde nu, i stället för vid schemats nästa körning. */
export async function skickaBestallning(id: string, sida: string): Promise<B2bSvar | { vantar: string }> {
  const v = await behorig("order", sida);
  if (arKlubbsparr(v.roll) || (v.roll && !kan(v.roll, "order"))) return { fel: "Bara personalen skickar ordrar." };
  const r = await skickaOrder(id, v.companyId);
  revalidatePath(sida);
  if (r.status === "vantar") return { vantar: r.text ?? "Ordern väntar." };
  return r.status === "skickad" ? { ok: true, id, status: "skickad" } : { fel: r.text ?? "Orderflödet sa nej." };
}

export type PrisAndring = { sku: string; /** null tar bort priset ur prislistan. */ pris: number | null; minQty: number };

/** Sparar bolagets prislista (krav 11.2): administratören sätter à-priset och minsta antal per artikel. */
export async function sparaPriser(andringar: PrisAndring[], sida: string): Promise<{ ok: true } | { fel: string }> {
  const v = await behorig("anvandare", sida);
  if (!Array.isArray(andringar) || !andringar.length || andringar.length > 500) return { fel: "Inget att spara." };
  const ogiltig = andringar.find((a) => !catalogProduct(a.sku) || (a.pris !== null && !(a.pris > 0 && a.pris <= 100_000)) || !(Number.isInteger(a.minQty) && a.minQty >= 1 && a.minQty <= 10_000));
  if (ogiltig) return { fel: `Kontrollera priset och minsta antal för ${ogiltig.sku}.` };
  try {
    for (const a of andringar) await sattPris(v.companyId, a.sku, a.pris, a.minQty);
    revalidatePath(sida);
    return { ok: true };
  } catch (e) {
    const r = svar(e);
    return { fel: "fel" in r ? r.fel : "Det gick inte just nu. Försök igen." };
  }
}
