import { farSeKlubb } from "@/lib/koppling/bildatkomst";
import { clubDetail } from "@/lib/newwave/clubRegistry";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const club = (await farSeKlubb(req, id)) ? await clubDetail(id) : null;
  if (!club) return Response.json({ error: "Hittades inte" }, { status: 404 });
  return Response.json(club, { headers: { "Cache-Control": "no-store" } });
}
