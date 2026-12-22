"use server";

import { revalidatePath } from "next/cache";
import { andraEgen, aterstallRegel, doljEgen, laggKategori, skapaEgen, sparaRegel, taBortEgen, taBortKategori } from "@/lib/egna/lager";
import { behorig } from "@/lib/konto/atkomst";
import { catalogProduct } from "@/lib/poc/catalog";

/** Bolagets egna produkter, kategorier och regler (krav U2 5.1–5.3). Allt kräver administratör och gäller det egna bolaget. */

const SIDA = "/newwave/craft/produkter";
export type Svar = { ok: string; id?: string; borta?: boolean } | { fel: string } | null;

/** Lägger in en ny produkt, eller ändrar `id`. */
export async function sparaProdukt(id: string | null, sku: string, data: unknown): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const r = id ? await andraEgen(v.companyId, id, data, v.userId) : await skapaEgen(v.companyId, sku, data, v.userId, (s) => Boolean(catalogProduct(s)));
  if ("fel" in r) return r;
  revalidatePath(SIDA, "layout");
  return { ok: "Sparat. Produkten går att välja i klubbkollektionen.", id: "id" in r ? r.id : id! };
}

export async function doljProdukt(id: string, dold: boolean): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  if (!(await doljEgen(v.companyId, id, dold, v.userId))) return { fel: "Produkten finns inte." };
  revalidatePath(SIDA, "layout");
  return { ok: dold ? "Dold. Produkten går inte att välja." : "Produkten går att välja igen." };
}

/** Tar bort produkten. Finns den hos klubbar eller i beställningar göms den i stället. */
export async function taBortProdukt(id: string): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const r = await taBortEgen(v.companyId, id, v.userId);
  if ("fel" in r) return r;
  revalidatePath(SIDA, "layout");
  return "gomd" in r ? { ok: `Produkten finns hos ${r.klubbprodukter} klubbar och i ${r.ordrar} beställningar, så den är dold i stället för borttagen.` } : { ok: "Borttagen.", borta: true };
}

export async function nyKategori(data: unknown): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const r = await laggKategori(v.companyId, data, v.userId);
  if ("fel" in r) return r;
  revalidatePath(SIDA, "layout");
  return { ok: `${r.namn} är tillagd.` };
}

export async function bortKategori(id: string): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const r = await taBortKategori(v.companyId, id);
  if ("fel" in r) return r;
  revalidatePath(SIDA, "layout");
  return { ok: "Kategorin är borttagen." };
}

/** En tekniks regel, för alla kategorier (`kategori` tom) eller en. */
export async function sparaRegeln(kategori: string, teknik: string, data: unknown, bekraftad: boolean): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const r = await sparaRegel(v.companyId, kategori, teknik, data, bekraftad, v.userId);
  if ("fel" in r) return r;
  revalidatePath(SIDA, "layout");
  return { ok: "Sparat. Regeln gäller det som skapas från nu." };
}

export async function aterstallRegeln(kategori: string, teknik: string): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  await aterstallRegel(v.companyId, kategori, teknik);
  revalidatePath(SIDA, "layout");
  return { ok: "Återställt." };
}
