import { z } from "zod";
import { medAi, underlagsnyckel } from "@/lib/ai/logg";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { redigeringsSparr } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { clientIp, createLimiter, envInt, readJson } from "@/lib/demoLimit";
import { errorMessage, hasOpenAIKey, TEXT_MODEL } from "@/lib/openai";
import { proposeTemplates } from "@/lib/newwave/wordmark/agent";
import { popularTemplates } from "@/lib/newwave/wordmark/stats";

export const maxDuration = 180;

const limiter = createLimiter(() => ({ perKey: envInt("NW_WORDMARK_AGENT_PER_IP_HOUR", 20), global: envInt("NW_WORDMARK_AGENT_GLOBAL_HOUR", 80), windowMs: 60 * 60 * 1000 }));
const DataUrl = z.string().regex(/^data:image\/(png|jpeg|webp);base64,/).max(8_000_000);
const Body = z
  .object({ images: z.array(DataUrl).max(3), note: z.string().max(300).optional(), popular: z.boolean().optional() })
  .refine((b) => b.popular || b.images.length > 0);

/**
 * Referensbilder in, förslag på mallar ut – eller, med `popular`, nya varianter av de mest valda mallarna.
 * Förslagen sparas inte: Craft ser dem på tre klubbar och godkänner först. Kräver Crafts
 * inloggning och rätten att göra designer.
 */
export async function POST(req: Request) {
  const sparr = await redigeringsSparr(req);
  if (sparr) return sparr;
  const parsed = Body.safeParse(await readJson(req, 25_000_000));
  if (!parsed.success) return Response.json({ error: "Ladda upp 1–3 bilder (PNG, JPG eller WebP)." }, { status: 400 });
  const [vem, bolag] = [await vemFran(req), await bolagFran(req)];
  if (!bolag) return utanBolag();
  if (!hasOpenAIKey("wordmark", bolag)) return Response.json({ error: "Mallagenten är inte tillgänglig just nu." }, { status: 503 });
  if (!limiter.take(clientIp(req)).ok) return Response.json({ error: "Många förslag på kort tid – försök igen om en stund." }, { status: 429 });
  try {
    const images = parsed.data.images.map((d) => Buffer.from(d.slice(d.indexOf(",") + 1), "base64"));
    const popular = parsed.data.popular ? await popularTemplates(3) : [];
    const { templates, dropped } = await medAi({ companyId: bolag, vem, detalj: { slag: "förslag", underlag: images.map(underlagsnyckel) } }, () => proposeTemplates(images, parsed.data.note ?? "", popular));
    if (!templates.length) return Response.json({ error: "Agenten hittade inget wordmark att bygga en mall av. Prova en tydligare bild." }, { status: 422 });
    await logga({ handelse: "ai_wordmark", vem, companyId: bolag, ai: { funktion: "Wordmark", modell: TEXT_MODEL }, detalj: { forslag: templates.map((t) => t.name) } });
    return Response.json({ templates, dropped });
  } catch (err) {
    console.error("newwave/wordmark/agent", errorMessage(err));
    return Response.json({ error: "Kunde inte ta fram förslag. Försök igen." }, { status: 502 });
  }
}
