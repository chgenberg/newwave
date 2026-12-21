"use server";

import { revalidatePath } from "next/cache";
import { forslagslank, skapaForslag } from "@/lib/forslag/forslag";
import { behorig, far } from "@/lib/konto/atkomst";
import { anvandarensKund } from "@/lib/konto/kund";
import { anvandarensTillatna } from "@/lib/konto/repo";

/** Ett nytt förslag (krav 14.3): bara för klubbar man når, och bara klubbens godkända sortiment. */
export async function nyttForslag(p: { clubId: string; rubrik: string; meddelande: string; produkter: string[]; visaPriser?: boolean }): Promise<{ url: string } | { fel: string }> {
  const v = await behorig("salj", "/portal/forslag");
  if (!(await anvandarensTillatna({ userId: v.userId, companyId: v.companyId, roll: v.roll }, [p.clubId])).length) return { fel: "Klubben hör inte till dina klubbar." };
  // Den som inte får se priser kan inte heller visa dem för någon annan.
  const visaPriser = far(v, "priser") && p.visaPriser !== false;
  try {
    const f = await skapaForslag({ companyId: v.companyId, clubId: p.clubId, skapadAv: v.userId, saljare: v.namn, rubrik: p.rubrik, meddelande: p.meddelande, produkter: p.produkter, visaPriser, kundId: (await anvandarensKund(v.userId, v.companyId))?.id });
    revalidatePath("/portal/forslag");
    return { url: forslagslank(f.id).url };
  } catch (e) {
    return { fel: e instanceof Error ? e.message : "Det gick inte just nu." };
  }
}
