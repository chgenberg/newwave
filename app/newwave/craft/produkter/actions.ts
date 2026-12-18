"use server";

import { revalidatePath } from "next/cache";
import { behorig } from "@/lib/konto/atkomst";
import { aterstallPlagg, PlaggDataSchema, sparaPlagg } from "@/lib/nwg/plaggAdmin";
import { nwgPlagg } from "@/lib/nwg/sortiment";

const SIDA = "/newwave/craft/produkter";
export type Svar = { ok: string } | { fel: string } | null;

/** Sparar plaggets ytor, hinder och mått (krav 5.3). Kräver administratör. */
export async function spara(nr: string, data: unknown): Promise<Svar> {
  const vem = await behorig("anvandare", `${SIDA}/${nr}`);
  if (!nwgPlagg(nr)) return { fel: "Plagget finns inte i New Waves sortiment." };
  const d = PlaggDataSchema.safeParse(data);
  if (!d.success) return { fel: d.error.issues[0]?.message ?? "Måtten eller ytorna är fel." };
  await sparaPlagg(nr, d.data, vem.userId);
  revalidatePath(SIDA);
  return { ok: "Sparat. Plagget går att välja i klubbkollektionen." };
}

export async function aterstall(nr: string): Promise<Svar> {
  await behorig("anvandare", `${SIDA}/${nr}`);
  await aterstallPlagg(nr);
  revalidatePath(SIDA);
  return { ok: "Återställt." };
}
