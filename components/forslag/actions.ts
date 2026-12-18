"use server";

import { revalidatePath } from "next/cache";
import { forslagslank, skapaForslag } from "@/lib/forslag/forslag";
import { behorig } from "@/lib/konto/atkomst";
import { anvandarensTillatna } from "@/lib/konto/repo";

/** Ett nytt förslag (krav 14.3): bara för klubbar man når, och bara klubbens godkända sortiment. */
export async function nyttForslag(p: { clubId: string; rubrik: string; meddelande: string; produkter: string[] }): Promise<{ url: string } | { fel: string }> {
  const v = await behorig("salj", "/portal/forslag");
  if (!(await anvandarensTillatna({ userId: v.userId, companyId: v.companyId, roll: v.roll }, [p.clubId])).length) return { fel: "Klubben hör inte till dina klubbar." };
  try {
    const f = await skapaForslag({ companyId: v.companyId, clubId: p.clubId, skapadAv: v.userId, saljare: v.namn, rubrik: p.rubrik, meddelande: p.meddelande, produkter: p.produkter });
    revalidatePath("/portal/forslag");
    return { url: forslagslank(f.id).url };
  } catch (e) {
    return { fel: e instanceof Error ? e.message : "Det gick inte just nu." };
  }
}
