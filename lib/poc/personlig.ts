import { createHash } from "node:crypto";
import { nivanHar } from "@/lib/halsduk/garn";
import { harBaksidesrader } from "@/lib/halsduk/sparad";
import { rensaText } from "@/lib/halsduk/text";
import { FONT_FILES } from "@/lib/scarfDesign";
import { loadFontFile } from "@/lib/scarfEngine";
import { personligSpec, readSpec, scarfKontroll, scarfPreview, type ScarfSpec, stickkontroll } from "./build";
import type { ClubProduct } from "./types";

export { personligSpec };

/**
 * Stick on demand (New Waves krav 12): slutkunden sätter sitt namn och nummer, eller en egen text på en eller två rader,
 * på klubbens godkända halsduk. Det stickas på baksidan; framsidan, märket, garnerna och typsnittet är den godkända halsdukens, så märket är redan
 * granskat. Varje personifierad orderrad får en egen stickfil (lib/poc/build.ts jobFiles), som stickeriets kontroll har
 * godkänt innan ordern tas emot. Motorn är densamma som för alla halsdukar; en halsduk utan personifiering stickas
 * exakt som förut.
 */

/** Namnet och numret, eller kundens egen text (`text`, raderna med radbrytning emellan) – då är namnet tomt. */
export type Personlig = { namn: string; nummer?: string; text?: string };

/** Högst så många tecken i namnet: längre namn blir för små för maskorna på framsidan. */
export const NAMN_MAX = 12;
const NAMN = /^[A-ZÅÄÖÆØÜÉ][A-ZÅÄÖÆØÜÉ -]*$/;

/** Namnet och numret, eller texten, som de stickas – eller felet att visa kunden. */
export function rensaPersonlig(p: { namn?: unknown; nummer?: unknown; text?: unknown }): Personlig | { fel: string } {
  if (String(p.text ?? "").trim()) {
    if (String(p.namn ?? "").trim() || String(p.nummer ?? "").trim()) return { fel: "Välj ett namn eller en egen text, inte båda." };
    const r = rensaText(p.text);
    return "fel" in r ? r : { namn: "", text: r.text };
  }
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

/**
 * Går klubbprodukten att personifiera? Klubbens publicerade halsduk, med plats för kundens rader på baksidan och en
 * nivå där det ingår (lib/halsduk/garn.ts). En halsduk utan nivå och mönster ur halsduksagenten går alltid.
 */
export const kanPersonifieras = (p: Pick<ClubProduct, "kind" | "spec" | "status">) => {
  if (p.kind !== "halsduk" || p.status !== "publicerad") return false;
  const spec = readSpec(p.spec);
  return spec?.kind === "halsduk" && nivanHar(spec.garn, "personlig") && (spec.pattern?.type !== "sparad" || harBaksidesrader(spec.pattern.halsduk, spec.idea));
};

/** Tecknen som halsdukens typsnitt saknar: de skulle stickas som en tom ruta. */
async function saknadeTecken(spec: ScarfSpec, text: string): Promise<string[]> {
  const typsnitt = await loadFontFile(FONT_FILES[spec.idea.font] ?? FONT_FILES.varsity);
  return [...new Set([...text].filter((t) => !/\s/.test(t) && typsnitt.charToGlyphIndex(t) === 0))];
}

type Prov = { ok: true } | { ok: false; fel: string };
/** Svaren för de senaste namnen och texterna: lagets lista prövas när den fylls i, när ordern sparas och när den bekräftas. */
const provade = new Map<string, Prov>();
const MAX_PROVADE = 3000;

/** Stickeriets kontroll för namnet eller texten på klubbens halsduk (krav 12.2, 12.5): klarar den reglerna, eller varför inte. */
export async function kontrolleraPersonlig(produkt: Pick<ClubProduct, "kind" | "spec" | "status">, p: Personlig): Promise<Prov> {
  const nyckel = createHash("sha256").update(JSON.stringify([produkt.kind, produkt.status, produkt.spec, p.namn, p.nummer ?? null, p.text ?? null])).digest("hex");
  const fanns = provade.get(nyckel);
  if (fanns) return fanns;
  const svar = await prova(produkt, p);
  if (svar === null) return { ok: false, fel: `Halsduken gick inte att sticka med ${p.text ? "texten" : "namnet"}. ${kortare(p)}` };
  provade.set(nyckel, svar);
  if (provade.size > MAX_PROVADE) provade.delete(provade.keys().next().value!);
  return svar;
}

const kortare = (p: Personlig) => (p.text ? "Prova en kortare text." : "Prova ett kortare namn.");

/** Null när stickningen inte gick att göra just nu: det svaret sparas inte. */
async function prova(produkt: Pick<ClubProduct, "kind" | "spec" | "status">, p: Personlig): Promise<Prov | null> {
  const spec = readSpec(produkt.spec);
  if (!kanPersonifieras(produkt) || spec?.kind !== "halsduk") return { ok: false, fel: "Den här produkten går inte att personifiera." };
  const text = Boolean(p.text);
  const saknas = await saknadeTecken(spec, `${p.text ?? p.namn}${p.nummer ?? ""}`).catch(() => []);
  if (saknas.length) return { ok: false, fel: `${saknas.length === 1 ? "Tecknet" : "Tecknen"} ${saknas.slice(0, 5).join(" ")} går inte att sticka i halsdukens typsnitt.` };
  const k = await scarfKontroll(personligSpec(spec, p)).catch(() => null);
  if (!k) return null;
  if (k.ok) {
    // Klarade designen inte kontrollen tillsammans med texten stickas en klassisk halsduk i stället: då är framsidan inte
    // den kunden köpte, och det får aldrig ske i tysthet.
    if (k.note && k.note !== (await stickkontroll(spec).catch(() => null))?.note) return { ok: false, fel: `Halsdukens design går inte att sticka tillsammans med ${text ? "texten" : "namnet"}. ${kortare(p)}` };
    return { ok: true };
  }
  // Märket är den godkända halsdukens: säger granskaren nej till det är det halsduken, inte namnet, som behöver ses över.
  if (k.varningar.some((v) => v.startsWith("Märket"))) return { ok: false, fel: "Klubbens halsduk behöver ses över innan den kan få ett namn. Kontakta Craft." };
  if (!text) return { ok: false, fel: "Namnet går inte att sticka läsbart. Prova ett kortare namn." };
  const [, hojd, minst] = /versalhöjd (\d+) mm.*?minst (\d+) mm/.exec(k.varningar.find((v) => v.startsWith("För liten text")) ?? "") ?? [];
  // Höjden är avrundad i kontrollen: strax under gränsen är den samma tal som gränsen.
  return { ok: false, fel: hojd ? `Texten blir för liten att läsa: bokstäverna blir ${Number(hojd) < Number(minst) ? `${hojd} mm höga, och minst ${minst} mm behövs` : `lägre än ${minst} mm`}. ${kortare(p)}` : `Texten går inte att sticka läsbart. ${kortare(p)}` };
}

/** Förhandsbilden av den personifierade halsduken (krav 12.2). */
export async function personligForhandsbild(produkt: Pick<ClubProduct, "kind" | "spec" | "status">, p: Personlig, size = 720): Promise<Buffer | null> {
  const spec = readSpec(produkt.spec);
  if (!kanPersonifieras(produkt) || spec?.kind !== "halsduk") return null;
  // Baksidan, där namnet stickas.
  return scarfPreview(personligSpec(spec, p), size, 1);
}
