import { halsdukFran } from "@/lib/halsduk/atkomst";
import { halsduksbild } from "@/lib/halsduk/lager";

/** Halsdukens framsida eller baksida som den blir stickad. `?v=` är halsdukens version. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; sida: string }> }) {
  const vem = await halsdukFran(req);
  if (vem instanceof Response) return vem;
  const { id, sida } = await ctx.params;
  const bild = sida === "fram" || sida === "bak" ? await halsduksbild(id, vem.companyId, sida === "bak" ? 1 : 0) : null;
  if (!bild) return new Response("Hittades inte", { status: 404 });
  return new Response(new Uint8Array(bild), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" } });
}
