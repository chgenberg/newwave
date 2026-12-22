import { loggaAi, medAi } from "@/lib/ai/logg";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { bolagFran } from "@/lib/konto/bolag";
import { z } from "zod";
import { clientIp, createLimiter, envInt, readJson } from "@/lib/demoLimit";
import { errorMessage, hasOpenAIKey, TEXT_MODEL } from "@/lib/openai";
import { lessons, readKey, type ReadResult, recall, remember } from "@/lib/newwave/wordmark/memory";
import { readDesign } from "@/lib/newwave/wordmark/reader";
import { roleFromRequest } from "@/lib/poc/auth";
import { RATT_SAKNAS, rattUr } from "@/lib/ratt";

export const maxDuration = 120;
/** Filens namn i loggen, utan att en lång text följer med. */
const kortFil = (namn: string) => namn.slice(0, 60);

const limiter = createLimiter(() => ({ perKey: envInt("NW_WORDMARK_READ_PER_IP_HOUR", 30), global: envInt("NW_WORDMARK_READ_GLOBAL_HOUR", 120), windowMs: 60 * 60 * 1000 }));
const Png = z.string().regex(/^data:image\/png;base64,/).max(6_000_000);
const Candidate = z.object({
  i: z.number().int().min(0).max(200),
  kind: z.enum(["text", "group", "shape", "image"]),
  text: z.string().max(80),
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  colors: z.array(z.string().regex(/^#[0-9A-F]{6}$/)).max(4),
  shapes: z.number().int().min(0).max(100_000),
});
const Body = z.object({ name: z.string().max(80), candidates: z.array(Candidate).min(1).max(60), image: Png, annotated: Png, fonts: z.array(z.string().max(80)).max(20).optional(), fresh: z.boolean().optional(), ratt: z.string().max(30).nullish() });

/**
 * En färdig design in, agentens tolkning ut: vilken del som är namnet, märket och dekoren, och vilka färger som är
 * klubbens. En fil som redan lästs kommer ur minnet, med Crafts rättelser, utan nytt AI-anrop – utom med `fresh`, som
 * testbänken använder för att mäta agenten på nytt. Kräver Crafts inloggning och att rätten att använda filen är
 * bekräftad (`ratt`, leverantörssvaret 5.4.1).
 */
export async function POST(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const parsed = Body.safeParse(await readJson(req, 14_000_000));
  if (!parsed.success) return Response.json({ error: "Kunde inte läsa designen." }, { status: 400 });
  const ratt = rattUr(parsed.data.ratt);
  if (!ratt) return Response.json({ error: RATT_SAKNAS }, { status: 400 });
  const key = readKey(parsed.data.candidates, parsed.data.image);
  const saved = await recall(key);
  // Varumärket är agentens bedömning – Craft rättar roller och färger, inte den.
  const [vem, bolag] = [await vemFran(req), await bolagFran(req).catch(() => null)];
  // Filens namn kan bära ett personnamn: det står bara i händelsen, inte i AI-loggen.
  const sammanhang = { companyId: bolag, vem };
  if (saved && !parsed.data.fresh) await medAi({ ...sammanhang, ref: saved.correctedAt ?? saved.at }, () => loggaAi({ funktion: "lasning", modell: saved.model, utfall: "sparat" }));
  if (saved && !parsed.data.fresh) return Response.json({ ...(saved.corrected ?? saved.agent), mark: saved.agent.mark, key, memory: saved.corrected ? "corrected" : "read", at: saved.correctedAt ?? saved.at, model: saved.model, lessons: 0 } satisfies ReadResult);
  if (!hasOpenAIKey("lasning", bolag)) return Response.json({ error: "Läsagenten är inte tillgänglig just nu." }, { status: 503 });
  if (!limiter.take(clientIp(req)).ok) return Response.json({ error: "Många designer på kort tid – försök igen om en stund." }, { status: 429 });
  try {
    const learned = await lessons();
    const at = new Date().toISOString();
    const [reading, aiLogg] = await medAi({ ...sammanhang, ref: at }, async (kvitto) => [await readDesign({ ...parsed.data, lessons: learned }), kvitto.id] as const);
    if (!Object.values(reading.roles).some((r) => r !== "ignore" && r !== "ornament")) return Response.json({ error: "Agenten hittade varken klubbnamn eller klubbmärke i designen." }, { status: 422 });
    // Crafts rättelser står kvar när agenten läser om filen.
    await remember({ ...saved, key, at, name: parsed.data.name, model: TEXT_MODEL, candidates: parsed.data.candidates, agent: reading });
    // Händelseloggen: AI-funktionen och modellen (leverantörssvaret 5.2.1). Designen finns inte än – filens namn står med.
    await logga({ handelse: "ai_lasning", vem, companyId: bolag, ai: { funktion: "Designläsning", modell: TEXT_MODEL }, detalj: { fil: parsed.data.name, nyckel: key, rattBekraftad: ratt, aiLogg } });
    return Response.json({ ...reading, key, memory: "new", at, model: TEXT_MODEL, lessons: learned.length } satisfies ReadResult);
  } catch (err) {
    console.error("newwave/wordmark/read", errorMessage(err));
    return Response.json({ error: "Kunde inte läsa designen. Försök igen." }, { status: 502 });
  }
}
