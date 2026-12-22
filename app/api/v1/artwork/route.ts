import { demoSparr } from "@/lib/konto/aldreApi";
import { z } from "zod";
import { produceArtwork } from "@/lib/artwork";
import { CLUBS } from "@/lib/club";
import { withBrand } from "@/lib/newwave/store";
import { errorMessage } from "@/lib/openai";
import { checkConcept, passesAll } from "@/lib/rules";
import { ConceptSchema } from "@/lib/schemas";
import { aiSparr } from "@/lib/aiSparr";

export const maxDuration = 300;

const Body = z.object({ clubId: z.string(), concept: ConceptSchema, feedback: z.string().max(1500).optional() });

export async function POST(req: Request) {
  const nej = await demoSparr(req);
  if (nej) return nej;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ogiltig förfrågan" }, { status: 400 });
  const sparrad = aiSparr(req, "bild");
  if (sparrad) return sparrad;
  const listed = CLUBS[parsed.data.clubId];
  if (!listed) return Response.json({ error: "Okänd klubb" }, { status: 404 });
  const club = await withBrand(listed);

  const checks = checkConcept(club, parsed.data.concept);
  if (!passesAll(checks)) {
    return Response.json({ error: "Motivet bryter mot klubbens regelbok", checks }, { status: 422 });
  }
  try {
    return Response.json(await produceArtwork(club, parsed.data.concept, parsed.data.feedback));
  } catch (err) {
    return Response.json({ error: errorMessage(err) }, { status: 502 });
  }
}
