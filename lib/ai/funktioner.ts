/**
 * AI-funktionerna i Next Wave (leverantörssvaret 5.1.1–5.1.3, AI-riktlinjerna §3, §7 och §12): registret över vad som
 * använder en AI-modell, till vad, och vilka uppgifter modellen får. Varje funktion har en egen omkopplare
 * (lib/ai/lage.ts) och varje anrop loggas (lib/ai/logg.ts). En ny funktion läggs till här först; anropet till modellen
 * tar funktionens namn (`openai("texter")`), och tests/ai-omkopplare.test.ts fäller ett anrop utan namn.
 *
 * Ren data utan importer, så att både servern och webbläsaren kan läsa den.
 */

type Uppgift = {
  /** Som funktionen heter i gränssnittet. */
  namn: string;
  /** Vad modellen gör. */
  gor: string;
  /** Vilka uppgifter modellen får. */
  far: string;
  modell: "text" | "bild" | "omskrivning" | "text och bild" | "text och moderering";
  /** `flodet`: klubbflödet, som alla bolag använder. `demo`: demo- och konceptverktygen, som inte finns i New Waves miljö. */
  grupp: "flodet" | "demo";
};

export const AI_REGISTER = {
  bilder: { namn: "AI-bilder av plaggen", gor: "Gör bilden av plagget på en person och plagget för sig, ur produktbilden.", far: "Produktbilden med trycket, klubbens namn, sport och färger.", modell: "bild", grupp: "flodet" },
  granskning: { namn: "Bildgranskningen", gor: "Säger om tryckets plats krockar med en söm, dragkedja eller ficka.", far: "New Waves foto av plagget och tryckets ruta.", modell: "text", grupp: "flodet" },
  lasning: { namn: "Designläsningen", gor: "Läser en uppladdad design och säger vad som är namn, märke och färger.", far: "Den uppladdade designen och filens namn.", modell: "text", grupp: "flodet" },
  texter: { namn: "Texterna till klubbarna", gor: "Skriver om inläggen och nyhetsbrevet.", far: "Texterna, klubbens namn, produkterna, priserna och shopadressen.", modell: "omskrivning", grupp: "flodet" },
  wordmark: { namn: "Wordmark-agenten och skisserna", gor: "Föreslår wordmarks ur en referensbild och skissar.", far: "Referensbilden, önskemålet, klubbens namn och färger.", modell: "text och bild", grupp: "flodet" },
  halsduk: { namn: "Halsduksagenten", gor: "Föreslår, ritar och granskar halsdukar och skriver texterna till dem.", far: "Klubbens namn, märke, färger och aktuella nyheter, uppladdade skisser.", modell: "text och bild", grupp: "demo" },
  klubbagent: { namn: "Klubbagenten", gor: "Svarar i klubbens chatt.", far: "Det som skrivs i chatten och klubbens produkter.", modell: "text", grupp: "demo" },
  support: { namn: "Supportchatten", gor: "Svarar på frågor om hubben.", far: "Det som skrivs i chatten, klubbens produkter och väntande godkännanden.", modell: "text", grupp: "demo" },
  omvarld: { namn: "Omvärldsbevakningen", gor: "Söker på webben varje vecka och sammanfattar.", far: "Sökorden och publicerade texter.", modell: "text", grupp: "demo" },
  koncept: { namn: "Konceptstudion", gor: "Föreslår koncept, motiv, foton och texter ur nyheter, och granskar dem.", far: "Klubbens profil, publicerade nyheter och egna motiv.", modell: "text och bild", grupp: "demo" },
  varumarke: { namn: "Varumärkesläsningen", gor: "Läser ett varumärke från en webbplats eller en varumärkesbok.", far: "Den publika webbplatsen eller den uppladdade boken.", modell: "text", grupp: "demo" },
  kampanj: { namn: "Kampanjbilderna och idéerna", gor: "Föreslår idéer till högtider och gör kampanjbilder med loggan.", far: "Loggan, namnet och färgerna.", modell: "text och bild", grupp: "demo" },
  derby: { namn: "Derbytävlingen", gor: "Modererar och betygsätter supportrarnas idéer.", far: "Idéerna, utan namn.", modell: "text och moderering", grupp: "demo" },
  monter: { namn: "Mässmontern", gor: "Läser besökarens webbplats, gör bilden av montern och granskar den.", far: "Den publika webbplatsen, loggan och namnet.", modell: "text och bild", grupp: "demo" },
} as const satisfies Record<string, Uppgift>;

export type AiFunktion = keyof typeof AI_REGISTER;
export const AI_FUNKTIONSLISTA = Object.keys(AI_REGISTER) as AiFunktion[];
/** Funktionernas namn, som de visas. */
export const AI_FUNKTIONER = Object.fromEntries(AI_FUNKTIONSLISTA.map((f) => [f, AI_REGISTER[f].namn])) as Record<AiFunktion, string>;
export const isAiFunktion = (v: unknown): v is AiFunktion => typeof v === "string" && Object.hasOwn(AI_REGISTER, v);
export const aiUppgift = (f: AiFunktion): Uppgift => AI_REGISTER[f];
/** Funktionens namn, också för en funktion som inte längre finns i registret. */
export const aiNamn = (f: string) => (isAiFunktion(f) ? AI_REGISTER[f].namn : f);

/** Riskklassen i EU:s AI-förordning, som New Waves centrala IT sätter i sitt register (AI-riktlinjerna §7 och §12). */
export const AI_RISK = { minimal: "Minimal", begransad: "Begränsad", hog: "Hög" } as const;
export type AiRisk = keyof typeof AI_RISK;
export const isAiRisk = (v: unknown): v is AiRisk => typeof v === "string" && Object.hasOwn(AI_RISK, v);

/** Leverantören av modellerna, som står i registret och i revisionen. */
export const AI_LEVERANTOR = "OpenAI";
