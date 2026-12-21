"use server";

import { type KlubbTraff, sokKlubb } from "@/lib/konto/klubbsok";
import { behorig } from "@/lib/konto/atkomst";

/** Klubbvalet på administratörens sidor. `hela`: hela registret, för vilka klubbar bolaget arbetar med. */
export async function hittaKlubbar(q: string, hela = false): Promise<KlubbTraff[]> {
  const v = await behorig("anvandare", "/newwave/craft/anvandare");
  return sokKlubb(v.companyId, String(q).slice(0, 80), !hela);
}
