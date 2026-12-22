"use server";

import { type AnmalanSvar, taEmotAnmalan } from "@/lib/ai/anmalan";
import { inloggad } from "@/lib/konto/session";

/** Formuläret längst ner på sidorna klubbar och kunder ser. Nyckeln i länken kontrolleras i lib/ai/anmalan.ts. */
export async function anmal(_prev: AnmalanSvar | null, form: FormData): Promise<AnmalanSvar> {
  const falt = (n: string) => String(form.get(n) ?? "");
  // Fältet syns inte för människor: är det ifyllt är det ett skript som skickar.
  if (falt("webbplats")) return { ok: "Tack! Vi tittar på det." };
  try {
    return await taEmotAnmalan({ sida: falt("sida"), nyckel: falt("nyckel"), meddelande: falt("meddelande"), epost: falt("epost") }, falt("sida") === "portal" ? await inloggad() : null);
  } catch (e) {
    console.error("ai/anmal", e instanceof Error ? e.message : e);
    return { fel: "Det gick inte att skicka. Försök igen." };
  }
}
