import { TEXT_MODEL, openai } from "@/lib/openai";
import type { Sokord } from "./db";
import type { Marknad } from "./marknader";

/**
 * Webbsökningen: modellen söker själv på webben (OpenAI:s sökverktyg) efter texter som andra publicerat och som nämner
 * sökordet, en marknad i taget och på marknadens språk. Den ger adresserna den har sett; varje adress läses sedan av
 * oss och kontrolleras (lib/omvarld/korning.ts), så att en träff aldrig bygger på modellens ord ensamt.
 *
 * Googles och Bings nyhetsflöden används inte: deras villkor tillåter bara privat, icke-kommersiellt bruk.
 */

export type Kandidat = { url: string; rubrik: string; kalla: string; datum: string };
export type Sokresultat = { kandidater: Kandidat[]; kallor: Set<string>; sokningar: number; tokensIn: number; tokensUt: number };

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["traffar"],
  properties: {
    traffar: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["url", "rubrik", "kalla", "datum"],
        properties: {
          url: { type: "string" },
          rubrik: { type: "string" },
          kalla: { type: "string", description: "Publicistens eller webbplatsens namn, t.ex. Dagens industri eller IFK Göteborg." },
          datum: { type: "string", description: "Publiceringsdatum som ÅÅÅÅ-MM-DD, tomt om det inte syns." },
        },
      },
    },
  },
} as const;

export async function sokMarknad(s: Sokord, m: Marknad, fran: string, idag: string): Promise<Sokresultat> {
  const egna = s.utesluts.length ? s.utesluts.join(", ") : "sökordets egna webbplatser";
  const res = await openai("omvarld").responses.create({
    model: TEXT_MODEL,
    include: ["web_search_call.action.sources"],
    tools: [{ type: "web_search", search_context_size: "medium", ...(m.land ? { user_location: { type: "approximate" as const, country: m.land } } : {}) }],
    input: [
      {
        role: "system",
        content: `Du är en omvärldsbevakare. Hitta texter som andra har publicerat på webben och som nämner sökordet: nyheter, branschpress, pressmeddelanden, förbunds-, föreningars och klubbars sidor, bloggar, tester, recensioner och forum.
Regler:
- Bara texter publicerade ${fran} eller senare. Hoppa över allt äldre.
- Inte ${egna}, och inte butikers produkt- eller kategorisidor.
- Gör flera sökningar på ${m.sprak}${m.land ? "" : " (internationella medier)"} med olika vinklar: nyheter, affärer, sponsring och samarbeten, klubbar, tester, forum.
- Hitta inte på något: varje träff ska vara en adress du har sett i sökresultaten.`,
      },
      { role: "user", content: `Sökord: ${s.sokord}${s.avgransning ? ` (${s.avgransning})` : ""}. Marknad: ${m.namn}. Dagens datum: ${idag}.` },
    ],
    text: { format: { type: "json_schema", name: "traffar", schema: SCHEMA, strict: true } },
  });
  const ut = JSON.parse(res.output_text) as { traffar: Kandidat[] };
  const sok = res.output.filter((o) => o.type === "web_search_call");
  const kallor = new Set<string>();
  for (const o of sok) if (o.action.type === "search") for (const k of o.action.sources ?? []) kallor.add(k.url);
  return { kandidater: ut.traffar, kallor, sokningar: sok.length, tokensIn: res.usage?.input_tokens ?? 0, tokensUt: res.usage?.output_tokens ?? 0 };
}
