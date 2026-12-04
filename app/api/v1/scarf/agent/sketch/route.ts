import { createHash } from "node:crypto";
import { z } from "zod";
import { readJson } from "@/lib/demoLimit";
import { errorMessage, hasOpenAIKey } from "@/lib/openai";
import { scarfClub } from "@/lib/scarfClub";
import { demoSvar } from "@/lib/scarfDemoMinne";
import { clubCrest } from "@/lib/scarfFlow";
import { scarfLimit } from "@/lib/scarfLimit";
import { RECIPES, type ScarfIdea } from "@/lib/scarfRecipes";
import { SketchError, readSketch, sketchColors, sketchIdeas, sketchImage } from "@/lib/scarfSketch";
import type { Signal } from "@/lib/types";

export const maxDuration = 120;

const Body = z.object({
  clubId: z.string().max(120),
  /** Skissen: en bild eller en PDF, som data-URL. */
  sketch: z.string().regex(/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/).max(11_000_000),
});

const view = (i: ScarfIdea) => ({ ...i, level: RECIPES[i.recipe].level, recipeLabel: RECIPES[i.recipe].label });
const WAIT_MS = 100_000;
const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new SketchError("Läsagenten svarade inte i tid. Försök igen om en stund.", 504)), ms))]);

/**
 * Ladda upp en skiss: läsagenten läser bottnen, ränderna, märkets plats och raderna, och svarar med färdiga idéer –
 * en per färgställning i skissen, högst tre – i samma form som idérutten. De stickas, kontrolleras och granskas som
 * alla andra. `missing` är det i skissen som inte gick att återge.
 */
export async function POST(req: Request) {
  const body = await readJson(req, 12_000_000);
  if (body === undefined) return Response.json({ error: "Skissen är för stor – välj en fil under 8 MB." }, { status: 413 });
  const parsed = Body.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Kunde inte läsa skissen – prova JPG, PNG eller PDF." }, { status: 400 });
  const { clubId, sketch } = parsed.data;
  // I demoläget spelas samma skiss för samma klubb upp som den lästes förra gången.
  return demoSvar(req, ["sketch", clubId, createHash("sha256").update(sketch).digest("hex")], 1300, (svar) => Array.isArray(svar.ideas) && svar.ideas.length > 0, () => svara(req, clubId, sketch));
}

async function svara(req: Request, clubId: string, sketch: string): Promise<Response> {
  const limited = scarfLimit(req, "run");
  if (limited) return limited;
  const found = await scarfClub(clubId);
  if (!found) return Response.json({ error: "Okänd klubb" }, { status: 404 });
  if (!hasOpenAIKey()) return Response.json({ error: "Ingen språkmodell är kopplad, så skissen kan inte läsas." }, { status: 503 });
  try {
    const jpg = await sketchImage(Buffer.from(sketch.split(",")[1] ?? "", "base64"));
    const crest = found.crest !== undefined ? found.crest : await clubCrest(found.club);
    const [read, seen] = await Promise.all([within(readSketch(jpg, crest), WAIT_MS), sketchColors(jpg)]);
    if (!read.isScarf || !read.variants.length) return Response.json({ error: "Bilden ser inte ut som en skiss av en halsduk. Ladda upp en skiss där hela halsduken syns." }, { status: 422 });
    const signal: Signal = { id: "skiss", kind: "custom", title: "Uppladdad skiss", detail: "Halsduken är läst ur beställarens egen skiss." };
    const { ideas, missing, summary } = sketchIdeas(found.club, read, seen, signal.title);
    return Response.json({ mode: "ai", note: null, signals: [signal], ideas: ideas.map(view), missing, summary });
  } catch (err) {
    if (err instanceof SketchError) return Response.json({ error: err.message }, { status: err.status });
    console.error("scarf/agent/sketch", errorMessage(err));
    return Response.json({ error: "Kunde inte läsa skissen just nu. Försök igen om en stund." }, { status: 502 });
  }
}
