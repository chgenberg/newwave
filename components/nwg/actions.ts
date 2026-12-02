"use server";

import { refresh } from "next/cache";
import { synkaSortiment } from "@/lib/nwg/sortiment";
import { forberedPublicerade } from "@/lib/nwg/stil";
import { hasRole } from "@/lib/poc/auth";

/** Knapparna i Merch API-delen på Crafts integrationssida. Kontrollerar Crafts inloggning vid varje anrop. */

export type MerchState = { error?: string; done?: string };

const UTLOGGAD = "Du är utloggad. Ladda om sidan och logga in som Craft igen.";

/** Hämtar New Waves blankplagg på nytt. Bara läsning hos New Wave. */
export async function synkaAction(): Promise<MerchState> {
  if (!(await hasRole("craft"))) return { error: UTLOGGAD };
  try {
    const r = await synkaSortiment();
    refresh();
    const text = `Hämtade ${r.plagg} plagg med ${r.skuer.toLocaleString("sv-SE")} varianter och ${r.bilder} bilder.`;
    return r.varningar.length ? { error: `${text} ${r.varningar.join(" ")}` } : { done: text };
  } catch (e) {
    console.error("[craft] nwg synk", e instanceof Error ? e.message : e);
    return { error: e instanceof Error && e.message ? e.message.slice(0, 200) : "Sortimentet gick inte att hämta just nu." };
  }
}

/** Förbereder nästa omgång publicerade produkter: bygger och kontrollerar det som skulle skickas. Inget skickas. */
export async function forberedAction(): Promise<MerchState> {
  if (!(await hasRole("craft"))) return { error: UTLOGGAD };
  try {
    const r = await forberedPublicerade({ max: 9 });
    refresh();
    if (!r.gjorda) return { done: "Inget väntade på att förberedas." };
    const delar = [`${r.forberedda} klara`, r.anmarkningar ? `${r.anmarkningar} med anmärkning` : "", r.fel ? `${r.fel} gick inte att bygga` : "", r.kvar ? `${r.kvar} väntar – tryck igen` : ""].filter(Boolean).join(", ");
    return r.fel ? { error: `Förberedde ${r.gjorda}: ${delar}.` } : { done: `Förberedde ${r.gjorda}: ${delar}.` };
  } catch (e) {
    console.error("[craft] nwg förbered", e instanceof Error ? e.message : e);
    return { error: "Produkterna gick inte att förbereda just nu. Försök igen." };
  }
}
