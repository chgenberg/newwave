import { z } from "zod";
import { medAi, underlagsnyckel } from "@/lib/ai/logg";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { redigeringsSparr } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { farSeKlubb } from "@/lib/koppling/bildatkomst";
import { clientIp, createLimiter, envInt, readJson } from "@/lib/demoLimit";
import { errorMessage, hasOpenAIKey, IMAGE_MODEL, IMAGE_QUALITY } from "@/lib/openai";
import { sketchWordmark } from "@/lib/newwave/wordmark/agent";
import { NU, ritklubb } from "@/lib/register/ritklubb";

export const maxDuration = 300;

const limiter = createLimiter(() => ({ perKey: envInt("NW_WORDMARK_SKETCH_PER_IP_HOUR", 12), global: envInt("NW_WORDMARK_SKETCH_GLOBAL_HOUR", 60), windowMs: 60 * 60 * 1000 }));
const Body = z.object({ image: z.string().regex(/^data:image\/(png|jpeg|webp);base64,/).max(8_000_000), club: z.string().max(40), note: z.string().max(200).optional() });

/** En rasterskiss i referensens stil med klubbens namn och färger – inspiration, inte en tryckfil. Kräver Crafts inloggning och rätten att göra designer. */
export async function POST(req: Request) {
  const sparr = await redigeringsSparr(req);
  if (sparr) return sparr;
  const parsed = Body.safeParse(await readJson(req, 9_000_000));
  if (!parsed.success) return Response.json({ error: "Ladda upp en referensbild (PNG, JPG eller WebP)." }, { status: 400 });
  const club = (await farSeKlubb(req, parsed.data.club)) ? await ritklubb(parsed.data.club, NU) : null;
  if (!club) return Response.json({ error: "Klubben finns inte." }, { status: 404 });
  const [vem, bolag] = [await vemFran(req), await bolagFran(req)];
  if (!bolag) return utanBolag();
  if (!hasOpenAIKey("wordmark", bolag)) return Response.json({ error: "Skisserna går inte att skapa just nu." }, { status: 503 });
  if (!limiter.take(clientIp(req)).ok) return Response.json({ error: "Många skisser på kort tid – försök igen om en stund." }, { status: 429 });
  try {
    const d = parsed.data.image;
    const bild = Buffer.from(d.slice(d.indexOf(",") + 1), "base64");
    const url = await medAi({ companyId: bolag, vem, detalj: { slag: "skiss", underlag: [underlagsnyckel(bild)] } }, () => sketchWordmark(bild, club, parsed.data.note ?? ""));
    await logga({ handelse: "ai_skiss", vem, companyId: bolag, ai: { funktion: "Skiss av wordmark", modell: `${IMAGE_MODEL}/${IMAGE_QUALITY}` }, detalj: { klubb: parsed.data.club } });
    return Response.json({ url });
  } catch (err) {
    console.error("newwave/wordmark/sketch", errorMessage(err));
    return Response.json({ error: "Kunde inte skissa. Försök igen." }, { status: 502 });
  }
}
