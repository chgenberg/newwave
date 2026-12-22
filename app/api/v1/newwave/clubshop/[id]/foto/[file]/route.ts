import { farSeKlubb } from "@/lib/koppling/bildatkomst";
import { readPhoto } from "@/lib/newwave/clubShopContent";

type Ctx = { params: Promise<{ id: string; file: string }> };

/** Ett nytt foto får ett nytt filnamn, så det gamla kan cachas länge. */
export async function GET(req: Request, ctx: Ctx) {
  const { id, file } = await ctx.params;
  const data = (await farSeKlubb(req, id)) ? await readPhoto(id, file) : null;
  if (!data) return new Response("Hittades inte", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable" } });
}
