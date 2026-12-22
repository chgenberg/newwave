"use server";

import { revalidatePath } from "next/cache";
import { andraEgen, aterstallRegel, doljEgen, egenProdukt, kategoriAv, laggKategori, skapaEgen, sparaRegel, taBortEgen, taBortKategori } from "@/lib/egna/lager";
import { behorig } from "@/lib/konto/atkomst";
import { logga } from "@/lib/konto/repo";
import { catalogProduct } from "@/lib/poc/catalog";

/** Bolagets egna produkter, kategorier och regler (krav U2 5.1–5.3). Allt kräver administratör och gäller det egna bolaget. */

const SIDA = "/newwave/craft/produkter";
export type Svar = { ok: string; id?: string; borta?: boolean } | { fel: string } | null;

/** Det som hände i bolagets händelser (sidan Användare). */
const handelse = (v: { userId: string; companyId: string }, action: string, target: string, detail: Record<string, unknown> = {}) => logga({ userId: v.userId, companyId: v.companyId, action, target: target.slice(0, 80), detail });

/** Lägger in en ny produkt, eller ändrar `id`. */
export async function sparaProdukt(id: string | null, sku: string, data: unknown): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const r = id ? await andraEgen(v.companyId, id, data, v.userId) : await skapaEgen(v.companyId, sku, data, v.userId, (s) => Boolean(catalogProduct(s)));
  if ("fel" in r) return r;
  const p = await egenProdukt(v.companyId, "id" in r ? r.id : id!);
  await handelse(v, id ? "egen-andrad" : "egen-ny", p?.sku ?? sku, { version: p?.version });
  revalidatePath(SIDA, "layout");
  return { ok: p?.dold ? "Sparat. Produkten är dold." : "Sparat. Produkten går att välja i klubbkollektionen.", id: "id" in r ? r.id : id! };
}

/** Döljer eller visar produkten. En dold produkt säljs inte någonstans; klubbprodukterna står kvar till den visas igen. */
export async function doljProdukt(id: string, dold: boolean): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const p = await egenProdukt(v.companyId, id);
  if (!p || !(await doljEgen(v.companyId, id, dold, v.userId))) return { fel: "Produkten finns inte." };
  await handelse(v, dold ? "egen-dold" : "egen-visad", p.sku);
  revalidatePath(SIDA, "layout");
  return { ok: dold ? "Dold. Produkten säljs inte längre, och det som är beställt går att tillverka." : "Produkten går att välja och beställa igen." };
}

const antal = (n: number, en: string, fler: string) => `${n} ${n === 1 ? en : fler}`;

/** Tar bort produkten. Finns den hos klubbar eller i beställningar döljs den i stället. */
export async function taBortProdukt(id: string): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const p = await egenProdukt(v.companyId, id);
  const r = await taBortEgen(v.companyId, id, v.userId);
  if ("fel" in r) return r;
  await handelse(v, "gomd" in r ? "egen-dold" : "egen-borttagen", p?.sku ?? id);
  revalidatePath(SIDA, "layout");
  if (!("gomd" in r)) return { ok: "Borttagen.", borta: true };
  const anvands = [r.klubbprodukter ? antal(r.klubbprodukter, "klubbprodukt", "klubbprodukter") : "", r.ordrar ? antal(r.ordrar, "beställning", "beställningar") : ""].filter(Boolean).join(" och ");
  return { ok: anvands ? `Produkten används i ${anvands}. Den är dold och säljs inte längre.` : "Produkten har funnits hos en klubb. Den är dold och säljs inte längre." };
}

export async function nyKategori(data: unknown): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const r = await laggKategori(v.companyId, data, v.userId);
  if ("fel" in r) return r;
  await handelse(v, "kategori-ny", r.namn);
  revalidatePath(SIDA, "layout");
  return { ok: `${r.namn} är tillagd.` };
}

export async function bortKategori(id: string): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const namn = kategoriAv(v.companyId, id)?.namn ?? id;
  const r = await taBortKategori(v.companyId, id);
  if ("fel" in r) return r;
  await handelse(v, "kategori-borttagen", namn);
  revalidatePath(SIDA, "layout");
  return { ok: "Kategorin är borttagen." };
}

/** En tekniks regel, för alla kategorier (`kategori` tom) eller en. */
export async function sparaRegeln(kategori: string, teknik: string, data: unknown, bekraftad: boolean): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  const r = await sparaRegel(v.companyId, kategori, teknik, data, bekraftad, v.userId);
  if ("fel" in r) return r;
  await handelse(v, "teknikregel", teknik, { kategori, bekraftad, regel: data });
  revalidatePath(SIDA, "layout");
  return { ok: "Sparat. Regeln gäller det som skapas från nu." };
}

export async function aterstallRegeln(kategori: string, teknik: string): Promise<Svar> {
  const v = await behorig("anvandare", SIDA);
  await aterstallRegel(v.companyId, kategori, teknik);
  await handelse(v, "teknikregel-aterstalld", teknik, { kategori });
  revalidatePath(SIDA, "layout");
  return { ok: "Återställt." };
}
