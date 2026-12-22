import sharp from "sharp";
import { z } from "zod";
import { behorigFran } from "@/lib/konto/atkomst";
import { forhandsbild } from "@/lib/bildmallar/detalj";
import { bolagetsVal, hamtaMall, mallFoto, renderaForKlubb, UTGANGEN, utgangen, YtorSchema } from "@/lib/bildmallar/mallar";
import { lasVal } from "@/lib/bildmallar/val";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { CLUB_ID } from "@/lib/newwave/clubRegistry";

export const maxDuration = 60;

const andel = z.number().min(0).max(1);
/** Den del av fotot som ritas, i andelar av det. */
const DelSchema = z.object({ x: andel, y: andel, w: z.number().min(0.05).max(1), h: z.number().min(0.05).max(1) }).refine((r) => r.x + r.w <= 1.001 && r.y + r.h <= 1.001);

/**
 * Förhandsbilden i verktyget: mallens foto med ytorna som de står i verktyget (sparade eller inte), ritat för en klubb.
 * Undantagen följer med i huvudet `X-Undantag` (JSON, URL-kodad). `liten`: en snabb bild medan delarna dras på plats, hela eller
 * bara den del (`del`) man ser i verktyget.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in." }, { status: 401 });
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { ytor?: unknown; clubId?: unknown; wordmark?: unknown; design?: unknown; liten?: unknown; del?: unknown } | null;
  const ytor = YtorSchema.safeParse(body?.ytor);
  const clubId = typeof body?.clubId === "string" && CLUB_ID.test(body.clubId) ? body.clubId : null;
  if (!ytor.success || !clubId) return Response.json({ fel: "Ytorna eller klubben är fel." }, { status: 400 });
  if (!(await tillatnaKlubbar(vem.companyId, [clubId])).length) return Response.json({ fel: "Klubben hör inte till bolaget." }, { status: 403 });
  const [mall, foto] = await Promise.all([hamtaMall(id, vem.companyId), mallFoto(id, vem.companyId)]);
  if (!mall || !foto) return Response.json({ fel: "Mallen finns inte." }, { status: 404 });
  if (utgangen(mall)) return Response.json({ fel: UTGANGEN }, { status: 410 });
  const design = await bolagetsVal(lasVal(body?.design ?? body?.wordmark), vem.companyId);
  if (!design) return Response.json({ fel: "Designen finns inte." }, { status: 404 });
  const liten = body?.liten === true ? 900 : undefined;
  const del = DelSchema.safeParse(body?.del);
  try {
    const r = await (liten ? forhandsbild({ ...mall, ytor: ytor.data }, foto.data, clubId, design, { liten, ...(del.success ? { del: del.data } : {}) }) : renderaForKlubb({ ...mall, ytor: ytor.data }, foto.data, clubId, design));
    const headers = { "X-Undantag": encodeURIComponent(JSON.stringify(r.undantag)), "Cache-Control": "no-store" };
    if (!r.png) return Response.json({ fel: r.undantag[0] ?? "Ingenting att rita.", undantag: r.undantag }, { status: 422, headers });
    const jpg = await sharp(r.png).resize({ width: liten ?? 1600, height: liten ?? 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer();
    return new Response(new Uint8Array(jpg), { headers: { ...headers, "Content-Type": "image/jpeg" } });
  } catch (e) {
    console.error("bildmallar/prov", e instanceof Error ? e.message : e);
    return Response.json({ fel: "Bilden gick inte att rita." }, { status: 500 });
  }
}
