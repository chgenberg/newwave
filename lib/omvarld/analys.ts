import { generateJson } from "@/lib/openai";
import type { Sokord } from "./db";

/**
 * Analysen: för varje träff om den verkligen handlar om sökordet (Craft sportmärket, inte hantverksöl), en kort
 * sammanfattning av vad som sägs, tonen för varumärket och ämnet. Därefter en samlad analys av perioden, som en
 * omvärldsanalytiker skulle skriva den överst i en veckorapport.
 */

export const AMNEN = ["Affärer", "Sponsring och samarbeten", "Produkter", "Klubbar och föreningar", "Tester och recensioner", "Evenemang", "Övrigt"] as const;
export type Ton = "positiv" | "neutral" | "negativ";

export type Underlag = { rubrik: string; kalla: string; datum: string | null; ingress: string; utdrag: string; text: string };
export type Bedomning = { relevant: boolean; sammanfattning: string; ton: Ton; amne: string };

const PER_ANROP = 12;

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
        required: ["nr", "relevant", "sammanfattning", "ton", "amne"],
        properties: {
          nr: { type: "integer" },
          relevant: { type: "boolean" },
          sammanfattning: { type: "string" },
          ton: { type: "string", enum: ["positiv", "neutral", "negativ"] },
          amne: { type: "string", enum: [...AMNEN] },
        },
      },
    },
  },
} as const;

const vad = (s: Sokord) => `${s.sokord}${s.avgransning ? ` (${s.avgransning})` : ""}`;

export async function bedom(s: Sokord, lista: Underlag[]): Promise<{ bedomningar: Bedomning[]; anrop: number }> {
  const ut: Bedomning[] = [];
  let anrop = 0;
  for (let i = 0; i < lista.length; i += PER_ANROP) {
    const del = lista.slice(i, i + PER_ANROP);
    const r = await generateJson<{ traffar: (Bedomning & { nr: number })[] }>({
      ai: "omvarld",
      system: `Du är omvärldsanalytiker åt ett varumärke och läser texter som nämner sökordet ${vad(s)}. För varje text:
- relevant: handlar texten om just det sökordet avser, och nämns det på riktigt (inte bara i en meny, en annons eller en lista med länkar)? Annars false.
- sammanfattning: en till två meningar på svenska om vad som sägs om ${s.sokord} – sakligt, utan värdeord, utan att upprepa rubriken.
- ton: vad texten betyder för ${s.sokord}: positiv, neutral eller negativ. Väg in händelsen, inte bara ordvalet – en partner som lämnar, kritik i ett test eller ett problem är negativt även om texten är vänlig.
- amne: det ämne som passar bäst.
Svara för varje nummer.`,
      user: del
        .map((u, j) => `## ${j + 1}\nKälla: ${u.kalla}${u.datum ? ` (${u.datum})` : ""}\nRubrik: ${u.rubrik}\nIngress: ${u.ingress}\nUtdrag: ${u.utdrag}\nText: ${u.text.slice(0, 2500)}`)
        .join("\n\n"),
      schemaName: "omvarld_bedomning",
      schema: SCHEMA as unknown as Record<string, unknown>,
    });
    anrop++;
    const efterNr = new Map(r.traffar.map((t) => [t.nr, t]));
    del.forEach((_, j) => {
      const t = efterNr.get(j + 1);
      ut.push(t ? { relevant: t.relevant, sammanfattning: t.sammanfattning, ton: t.ton, amne: t.amne } : { relevant: true, sammanfattning: "", ton: "neutral", amne: "Övrigt" });
    });
  }
  return { bedomningar: ut, anrop };
}

/** Periodens samlade analys: vad som sägs om sökordet, i tre till fem meningar. */
export async function samladAnalys(s: Sokord, period: string, traffar: (Bedomning & { kalla: string; rubrik: string })[]): Promise<string> {
  if (!traffar.length) return `Inga nya omnämnanden av ${s.sokord} hittades ${period}.`;
  const r = await generateJson<{ analys: string }>({
    ai: "omvarld",
    system: `Du är omvärldsanalytiker och skriver veckans analys för ${vad(s)}: tre till fem meningar på svenska om vad som sägs, vilka teman som återkommer, vad som sticker ut och om något bör följas upp. Sakligt och konkret, utan rubrik, punktlistor eller inledande fraser som "Under veckan".`,
    user: `Period: ${period}. ${traffar.length} omnämnanden:\n${traffar.map((t) => `- ${t.kalla}: ${t.rubrik} – ${t.sammanfattning} (${t.ton}, ${t.amne})`).join("\n")}`,
    schemaName: "omvarld_analys",
    schema: { type: "object", additionalProperties: false, required: ["analys"], properties: { analys: { type: "string" } } },
  });
  return r.analys.trim();
}
