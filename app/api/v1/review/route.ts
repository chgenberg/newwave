import { feltext } from "@/lib/fel";
import { demoSparr } from "@/lib/konto/aldreApi";
import { z } from "zod";
import { CLUBS } from "@/lib/club";
import { withBrand } from "@/lib/newwave/store";
import { hasOpenAIKey } from "@/lib/openai";
import { reviewAsset, verdictFor } from "@/lib/reviewer";
import { ConceptSchema, fileUrl } from "@/lib/schemas";
import { loadFile } from "@/lib/store";
import { aiSparr } from "@/lib/aiSparr";

export const maxDuration = 120;

const Body = z.object({ clubId: z.string(), concept: ConceptSchema, imageUrl: fileUrl, kind: z.enum(["motiv", "produktfoto"]) });

export async function POST(req: Request) {
  const nej = await demoSparr(req);
  if (nej) return nej;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ogiltig förfrågan" }, { status: 400 });
  const sparrad = aiSparr(req, "text");
  if (sparrad) return sparrad;
  const { clubId, concept, imageUrl, kind } = parsed.data;
  const listed = CLUBS[clubId];
  if (!listed) return Response.json({ error: "Okänd klubb" }, { status: 404 });
  const club = await withBrand(listed);

  if (!hasOpenAIKey("koncept")) {
    const demo = { realism: 8, relevance: 8, brandFit: 9, sales: 8 };
    return Response.json({ ...demo, verdict: verdictFor(club, demo), strengths: ["Demoläge"], issues: [], summary: "Demobetyg utan AI." });
  }
  const file = await loadFile(imageUrl.split("/").pop()!);
  if (!file) return Response.json({ error: "Bilden hittades inte" }, { status: 404 });
  try {
    return Response.json(await reviewAsset(club, concept, [file.data], kind));
  } catch (err) {
    return Response.json({ error: feltext(err, "review") }, { status: 502 });
  }
}
