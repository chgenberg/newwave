import sharp from "sharp";
import { behorigFran } from "@/lib/konto/atkomst";
import { hamtaMall, mallFoto, renderaForKlubb, YtorSchema } from "@/lib/bildmallar/mallar";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { CLUB_ID } from "@/lib/newwave/clubRegistry";

export const maxDuration = 60;

/**
 * Förhandsbilden i verktyget: mallens foto med ytorna som de står i verktyget (sparade eller inte), ritat för en klubb.
 * Undantagen följer med i huvudet `X-Undantag` (JSON, URL-kodad).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in." }, { status: 401 });
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { ytor?: unknown; clubId?: unknown; wordmark?: unknown } | null;
  const ytor = YtorSchema.safeParse(body?.ytor);
  const clubId = typeof body?.clubId === "string" && CLUB_ID.test(body.clubId) ? body.clubId : null;
  if (!ytor.success || !clubId) return Response.json({ fel: "Ytorna eller klubben är fel." }, { status: 400 });
  if (!(await tillatnaKlubbar(vem.companyId, [clubId])).length) return Response.json({ fel: "Klubben hör inte till bolaget." }, { status: 403 });
  const [mall, foto] = await Promise.all([hamtaMall(id, vem.companyId), mallFoto(id, vem.companyId)]);
  if (!mall || !foto) return Response.json({ fel: "Mallen finns inte." }, { status: 404 });
  const wordmark = typeof body?.wordmark === "string" && /^[a-z0-9-]{1,60}$/.test(body.wordmark) ? body.wordmark : undefined;
  try {
    const r = await renderaForKlubb({ ...mall, ytor: ytor.data }, foto.data, clubId, { wordmark });
    const headers = { "X-Undantag": encodeURIComponent(JSON.stringify(r.undantag)), "Cache-Control": "no-store" };
    if (!r.png) return Response.json({ fel: r.undantag[0] ?? "Ingenting att rita.", undantag: r.undantag }, { status: 422, headers });
    const jpg = await sharp(r.png).resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer();
    return new Response(new Uint8Array(jpg), { headers: { ...headers, "Content-Type": "image/jpeg" } });
  } catch (e) {
    console.error("bildmallar/prov", e instanceof Error ? e.message : e);
    return Response.json({ fel: "Bilden gick inte att rita." }, { status: 500 });
  }
}
