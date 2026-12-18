import { personligSpec, readSpec, scarfKontroll, scarfPreview } from "./build";
import type { ClubProduct } from "./types";

export { personligSpec };

/**
 * Stick on demand (New Waves krav 12): slutkunden sätter sitt namn och nummer på klubbens godkända halsduk. Namnet och
 * numret stickas på baksidan; framsidan, märket, garnerna och typsnittet är den godkända halsdukens, så märket är redan
 * granskat. Varje personifierad orderrad får en egen stickfil (lib/poc/build.ts jobFiles), som stickeriets kontroll har
 * godkänt innan ordern tas emot. Motorn är densamma som för alla halsdukar; en halsduk utan personifiering stickas
 * exakt som förut.
 */

export type Personlig = { namn: string; nummer?: string };

/** Högst så många tecken i namnet: längre namn blir för små för maskorna på framsidan. */
export const NAMN_MAX = 12;
const NAMN = /^[A-ZÅÄÖÆØÜÉ][A-ZÅÄÖÆØÜÉ -]*$/;

/** Namnet och numret som de stickas, eller felet att visa kunden. */
export function rensaPersonlig(p: { namn?: unknown; nummer?: unknown }): Personlig | { fel: string } {
  const namn = String(p.namn ?? "")
    .normalize("NFC")
    .toLocaleUpperCase("sv-SE")
    .replace(/\s+/g, " ")
    .trim();
  const nummer = String(p.nummer ?? "").trim();
  if (namn.length < 2) return { fel: "Skriv ett namn på minst två bokstäver." };
  if (namn.length > NAMN_MAX) return { fel: `Högst ${NAMN_MAX} tecken i namnet.` };
  if (!NAMN.test(namn)) return { fel: "Namnet får bara ha bokstäver, mellanslag och bindestreck." };
  if (nummer && !/^\d{1,2}$/.test(nummer)) return { fel: "Numret är en eller två siffror." };
  return { namn, ...(nummer ? { nummer } : {}) };
}

/** Går klubbprodukten att personifiera? Klubbens publicerade halsduk. */
export const kanPersonifieras = (p: Pick<ClubProduct, "kind" | "spec" | "status">) => p.kind === "halsduk" && p.status === "publicerad" && readSpec(p.spec)?.kind === "halsduk";

/** Stickeriets kontroll för namnet på klubbens halsduk (krav 12.2, 12.5): klarar den reglerna, eller varför inte. */
export async function kontrolleraPersonlig(produkt: Pick<ClubProduct, "kind" | "spec" | "status">, p: Personlig): Promise<{ ok: true } | { ok: false; fel: string }> {
  const spec = readSpec(produkt.spec);
  if (!kanPersonifieras(produkt) || spec?.kind !== "halsduk") return { ok: false, fel: "Den här produkten går inte att personifiera." };
  const k = await scarfKontroll(personligSpec(spec, p)).catch(() => null);
  if (!k) return { ok: false, fel: "Halsduken gick inte att sticka med namnet. Prova ett kortare namn." };
  if (k.ok) return { ok: true };
  // Märket är den godkända halsdukens: säger granskaren nej till det är det halsduken, inte namnet, som behöver ses över.
  if (k.varningar.some((v) => v.startsWith("Märket"))) return { ok: false, fel: "Klubbens halsduk behöver ses över innan den kan få ett namn. Kontakta Craft." };
  return { ok: false, fel: "Namnet går inte att sticka läsbart. Prova ett kortare namn." };
}

/** Förhandsbilden av den personifierade halsduken (krav 12.2). */
export async function personligForhandsbild(produkt: Pick<ClubProduct, "kind" | "spec" | "status">, p: Personlig, size = 720): Promise<Buffer | null> {
  const spec = readSpec(produkt.spec);
  if (!kanPersonifieras(produkt) || spec?.kind !== "halsduk") return null;
  // Baksidan, där namnet stickas.
  return scarfPreview(personligSpec(spec, p), size, 1);
}
