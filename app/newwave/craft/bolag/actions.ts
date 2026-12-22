"use server";

import { revalidatePath } from "next/cache";
import { sattValbara } from "@/lib/bolag/produkter";
import { isKanal, sattKanal } from "@/lib/bolag/publicering";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { klubbarSomFinns } from "@/lib/konto/klubbsok";
import { logga, sattKlubbar } from "@/lib/konto/repo";
import { pocCatalog } from "@/lib/poc/catalog";

const SIDA = "/newwave/craft/bolag";
export type BolagSvar = { ok: true } | { fel: string } | null;

/** Klubbarna bolaget arbetar med. `alla` tar bort urvalet: då gäller hela registret, som utan inställning. */
export async function sparaKlubbar(p: { alla: true } | { klubbar: string[] }): Promise<BolagSvar> {
  const v = await behorigPersonal("anvandare", SIDA);
  let klubbar: string[] = [];
  if (!("alla" in p)) {
    klubbar = await klubbarSomFinns(v.companyId, p.klubbar.slice(0, 6000));
    if (!klubbar.length) return { fel: "Välj minst en klubb." };
  }
  try {
    await sattKlubbar(v.companyId, klubbar);
    await logga({ userId: v.userId, companyId: v.companyId, action: "bolagets-klubbar", detail: { antal: klubbar.length || "alla" } });
    revalidatePath(SIDA);
    return { ok: true };
  } catch (e) {
    console.error("bolag/klubbar", e instanceof Error ? e.message : e);
    return { fel: "Det gick inte just nu. Försök igen." };
  }
}

/** Produkterna som går att välja i klubbkollektionen och shopparna. `visade` är de som fanns på sidan. */
export async function sparaProdukter(visade: string[], valbara: string[]): Promise<BolagSvar> {
  const v = await behorigPersonal("anvandare", SIDA);
  const finns = new Set(pocCatalog().map((p) => p.sku));
  const alla = visade.filter((s) => finns.has(s));
  const pa = valbara.filter((s) => alla.includes(s));
  if (!pa.length) return { fel: "Minst en produkt måste gå att välja." };
  try {
    const { avvalda } = await sattValbara(v.companyId, alla, pa, v.userId);
    await logga({ userId: v.userId, companyId: v.companyId, action: "bolagets-produkter", detail: { avvalda } });
    revalidatePath(SIDA);
    return { ok: true };
  } catch (e) {
    console.error("bolag/produkter", e instanceof Error ? e.message : e);
    return { fel: "Det gick inte just nu. Försök igen." };
  }
}

/** Vart bolaget publicerar (krav 10.2). En avstängd kanal stoppar nytt; det som redan är publicerat står kvar. */
export async function sparaKanal(kanal: string, pa: boolean): Promise<BolagSvar> {
  const v = await behorigPersonal("anvandare", SIDA);
  if (!isKanal(kanal)) return { fel: "Okänd kanal." };
  try {
    await sattKanal(v.companyId, kanal, pa === true, v.userId);
    await logga({ userId: v.userId, companyId: v.companyId, action: "bolagets-publicering", detail: { kanal, pa: pa === true } });
    revalidatePath("/newwave/craft", "layout");
    return { ok: true };
  } catch (e) {
    console.error("bolag/publicering", e instanceof Error ? e.message : e);
    return { fel: "Det gick inte just nu. Försök igen." };
  }
}
