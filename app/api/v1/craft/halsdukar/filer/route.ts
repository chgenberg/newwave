import sharp from "sharp";
import { z } from "zod";
import { createLimiter, readJson } from "@/lib/demoLimit";
import { halsdukFran } from "@/lib/halsduk/atkomst";
import { SignSchema } from "@/lib/scarfFlow";
import { saveFile } from "@/lib/store";

export const maxDuration = 60;

const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("photo"), dataUrl: z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/).max(5_600_000) }),
  z.object({ kind: z.literal("sign"), strokes: SignSchema.shape.strokes }),
]);
/** Per person: filerna blir kvar på disken. */
const sparr = createLimiter(() => ({ perKey: 80, global: 400, windowMs: 60 * 60_000 }));

/**
 * Fotot eller namnteckningarna till en sparad halsduk, från rutan Ändra. Gör samma sak som halsduksagentens egen
 * uppladdning (app/api/v1/scarf/agent/upload), som är stängd i New Waves miljö, men för den som är inloggad och får
 * ändra bolagets halsdukar. Svaret är filens namn, som skickas med när halsduken sparas.
 */
export async function POST(req: Request) {
  const vem = await halsdukFran(req, "design");
  if (vem instanceof Response) return vem;
  const v = sparr.take(vem.userId);
  if (!v.ok) return Response.json({ error: "Många bilder har laddats upp den senaste timmen. Försök igen om en stund." }, { status: 429, headers: { "Retry-After": String(v.retryAfterSec) } });
  const body = await readJson(req, 6_000_000);
  if (body === undefined) return Response.json({ error: "Bilden är för stor – välj en under 4 MB." }, { status: 413 });
  const p = Body.safeParse(body);
  if (!p.success) return Response.json({ error: "Kunde inte läsa det som laddades upp." }, { status: 400 });
  if (p.data.kind === "sign") return Response.json({ file: (await saveFile(JSON.stringify({ v: 1, strokes: p.data.strokes }), "json")).id });
  // Fotot vänds rätt efter kamerans uppgift och sparas i den storlek porträttet stickas från, som i agenten.
  const jpg = await sharp(Buffer.from(p.data.dataUrl.split(",")[1] ?? "", "base64"), { limitInputPixels: 60_000_000 })
    .rotate()
    .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#FFFFFF" })
    .jpeg({ quality: 90 })
    .toBuffer()
    .catch(() => null);
  if (!jpg) return Response.json({ error: "Kunde inte läsa fotot – prova JPG eller PNG." }, { status: 400 });
  return Response.json({ file: (await saveFile(jpg, "jpg")).id });
}
