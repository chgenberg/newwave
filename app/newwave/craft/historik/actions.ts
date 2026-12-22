"use server";

import { revalidatePath } from "next/cache";
import { aterkallaHistoriknyckel, skapaHistoriknyckel } from "@/lib/historik/nycklar";
import { kravBehorighet } from "@/lib/konto/session";

const SIDA = "/newwave/craft/historik";
export type NyckelSvar = { nyckel: string } | { fel: string } | null;

/** En läsnyckel till historik-API:et. Bara en administratör med eget konto. Nyckeln finns bara i det här svaret. */
export async function skapaNyckel(_prev: NyckelSvar, form: FormData): Promise<NyckelSvar> {
  const inne = await kravBehorighet("anvandare", SIDA);
  const r = await skapaHistoriknyckel(inne.company.id, String(form.get("namn") ?? ""), inne.user.id);
  revalidatePath(SIDA);
  return "fel" in r ? r : { nyckel: r.nyckel };
}

export async function aterkallaNyckel(id: string): Promise<{ ok: true } | { fel: string }> {
  const inne = await kravBehorighet("anvandare", SIDA);
  const bort = await aterkallaHistoriknyckel(inne.company.id, String(id), inne.user.id);
  revalidatePath(SIDA);
  return bort ? { ok: true } : { fel: "Nyckeln finns inte." };
}
