"use server";

import { kravRapport } from "@/lib/oversikt/atkomst";
import { sokArtikel, sokRapportKlubb, type Traff } from "@/lib/oversikt/sok";

/** Sökningen i Översiktens filter: bara klubbar och artiklar ur ett bolag personen får se rapporter för. */
export async function sokFilter(vad: "klubb" | "artikel", q: string, bolag?: string): Promise<Traff[]> {
  const r = await kravRapport("/newwave/craft/oversikt", typeof bolag === "string" ? bolag : undefined);
  const s = String(q ?? "").slice(0, 80);
  return vad === "artikel" ? sokArtikel(r.bolag.id, s) : sokRapportKlubb(r.bolag.id, s);
}
