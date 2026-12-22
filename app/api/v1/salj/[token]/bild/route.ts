import { saljbild } from "@/lib/salj/bild";
import { bredden, lasBild, oppna } from "@/lib/salj/delning";

export const maxDuration = 60;

/**
 * En bild i säljmaterialet. Länken måste gälla (en återkallad länk ger inga bilder), och bilden måste vara en som
 * stått på dokumentets sidor: adressen är signerad för dokumentet. Bilden kontrolleras mot godkännandet när den hämtas.
 */
export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const o = await oppna(token);
  const b = o && lasBild(q.get("b"), o.dokument.id);
  if (!o || !b) return new Response("Hittades inte", { status: 404 });
  const bild = await saljbild(b, o.dokument.companyId, bredden(Number(q.get("w")) || 960), q.get("land") ?? undefined).catch((e) => (console.error("salj/bild", e instanceof Error ? e.message : e), null));
  if (!bild) return new Response("Hittades inte", { status: 404 });
  return new Response(new Uint8Array(bild.data), { headers: { "Content-Type": `image/${bild.typ}`, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}
