"use server";

import { revalidatePath } from "next/cache";
import { textUrListfil } from "@/lib/b2b/listfil";
import type { Garn } from "@/lib/halsduk/garn";
import { sattHalsduken } from "@/lib/halsduk/lage";
import { sparaOrd } from "@/lib/halsduk/ord";
import { lasGarner, type PaketIn, rensaPaket, sattVal, sparaNiva, sparaPaket, taBortNiva, taBortPaket } from "@/lib/halsduk/paket";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { logga } from "@/lib/konto/repo";

const SIDA = "/newwave/craft/bolag";
const GARN = "/newwave/craft/bolag/garn";
export type HalsdukSvar = { ok: true } | { fel: string };
const NERE = { fel: "Det gick inte just nu. Försök igen." };

/** Kör ändringen, loggar den och läser om sidorna som visar den. */
async function andra(sida: string, namn: string, gor: (v: Awaited<ReturnType<typeof behorigPersonal>>) => Promise<{ fel: string } | Record<string, unknown>>): Promise<HalsdukSvar> {
  const v = await behorigPersonal("anvandare", sida);
  try {
    const r = await gor(v);
    if ("fel" in r && typeof r.fel === "string") return { fel: r.fel };
    await logga({ userId: v.userId, companyId: v.companyId, action: namn, detail: r });
    revalidatePath("/newwave/craft", "layout");
    return { ok: true };
  } catch (e) {
    console.error(`bolag/${namn}`, e instanceof Error ? e.message : e);
    return NERE;
  }
}

/** Halsduken i klubbkollektionen, shopparna och säsongerna, av eller på för bolaget. Det som är publicerat ligger kvar. */
export async function sparaHalsduken(pa: boolean): Promise<HalsdukSvar> {
  return andra(SIDA, "halsduk_flodet", async (v) => {
    await sattHalsduken(v.companyId, pa === true, v.userId);
    return { pa: pa === true };
  });
}

/** Orden som inte får stickas eller tryckas i kundens namn och texter. Orden själva står inte i historiken. */
export async function sparaSparradeOrd(text: string): Promise<HalsdukSvar> {
  return andra(SIDA, "sparrade_ord", (v) => sparaOrd(v.companyId, String(text ?? "").slice(0, 150_000), v.userId));
}

/** Färgpaketet och nivån för nya halsdukar. */
export async function sparaGarnval(val: { paket: string | null; niva: string | null }): Promise<HalsdukSvar> {
  return andra(GARN, "halsduk_garnval", async (v) => {
    const r = await sattVal(v.companyId, { paket: val.paket || null, niva: val.niva || null }, v.userId);
    return "fel" in r ? r : { paket: val.paket || null, niva: val.niva || null };
  });
}

/** Garnerna ur en fil (Excel eller CSV) eller inklistrad text, för formuläret. Inget sparas. */
export async function lasGarnfil(form: FormData): Promise<{ garner: Garn[]; utan: string[] } | { fel: string }> {
  await behorigPersonal("anvandare", GARN);
  const fil = form.get("fil");
  let text = String(form.get("text") ?? "").slice(0, 200_000);
  if (fil instanceof File) {
    const r = await textUrListfil(fil.name, Buffer.from(await fil.arrayBuffer().catch(() => new ArrayBuffer(0))));
    if ("fel" in r) return r;
    text = r.text;
  }
  const { garner, utan } = lasGarner(text);
  return garner.length ? { garner, utan } : { fel: "Hittade inga garner. En rad per garn: namn, kod och färg som #RRGGBB." };
}

export async function sparaGarnpaket(p: PaketIn & { id?: string }): Promise<HalsdukSvar> {
  return andra(GARN, "garnpaket", async (v) => {
    const rent = rensaPaket(p);
    if ("fel" in rent) return rent;
    const sparat = await sparaPaket(v.companyId, rent, v.userId, p.id || undefined);
    return sparat ? { paket: sparat.id, namn: sparat.namn, version: sparat.version, garner: sparat.garner.length } : { fel: "Färgpaketet finns inte längre." };
  });
}

export async function raderaGarnpaket(id: string): Promise<HalsdukSvar> {
  return andra(GARN, "garnpaket_borttaget", async (v) => ((await taBortPaket(v.companyId, String(id))) ? { paket: id } : { fel: "Färgpaketet finns inte längre." }));
}

export async function sparaHalsduksniva(n: { id?: string; namn: string; ingar: string[]; paket: string[] }): Promise<HalsdukSvar> {
  return andra(GARN, "halsduk_niva", async (v) => {
    const r = await sparaNiva(v.companyId, n, v.userId, n.id || undefined);
    return !r ? { fel: "Nivån finns inte längre." } : "fel" in r ? r : { niva: r.id, namn: r.namn };
  });
}

export async function raderaHalsduksniva(id: string): Promise<HalsdukSvar> {
  return andra(GARN, "halsduk_niva_borttagen", async (v) => ((await taBortNiva(v.companyId, String(id))) ? { niva: id } : { fel: "Nivån finns inte längre." }));
}
