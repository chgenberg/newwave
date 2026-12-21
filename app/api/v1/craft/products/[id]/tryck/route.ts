import { publiceringsSparr } from "@/lib/konto/atkomst";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";
import { sparaJustering, tryckMed } from "@/lib/poc/justering";
import { getClubProduct, getDesign, orderCounts } from "@/lib/poc/store";
import { JusteringSchema, lasJusteringParam } from "@/lib/tryck/justering";
import { shopProductView } from "../../view";

export const maxDuration = 60;

/** Trycket med en justering (`j=skala,x,y`, krav 3.3): mockupen, måtten i cm och platsens kontroll – utan att spara. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const p = await getClubProduct(id, bolag);
  if (!p) return Response.json({ error: "Produkten finns inte." }, { status: 404 });
  try {
    const info = await tryckMed(p, lasJusteringParam(new URL(req.url).searchParams.get("j")));
    return info ? Response.json(info) : Response.json({ error: "Trycket går bara att justera på New Waves plagg." }, { status: 400 });
  } catch (e) {
    console.error("craft/products/tryck", id, e instanceof Error ? e.message : e);
    return Response.json({ error: e instanceof Error ? e.message : "Trycket gick inte att räkna ut." }, { status: 500 });
  }
}

/** Sparar justeringen (`{ justering: null }` går tillbaka till standardplatsen). */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await publiceringsSparr(req);
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { justering?: unknown } | null;
  const j = body?.justering === null ? null : JusteringSchema.safeParse(body?.justering);
  if (j !== null && !j.success) return Response.json({ error: "Storleken eller platsen är fel." }, { status: 400 });
  try {
    const r = await sparaJustering(id, bolag, j === null ? null : j.data);
    if ("fel" in r) return Response.json({ error: r.fel }, { status: 422 });
    await logga({ handelse: "tryck_justerat", vem: await vemFran(req), clubProductId: id, detalj: { justering: j === null ? "standardplatsen" : j.data } });
    const [design, orders] = await Promise.all([getDesign(r.product.designId, bolag), orderCounts([id])]);
    return Response.json({ product: shopProductView(r.product, design ?? undefined, orders[id] ?? 0) });
  } catch (e) {
    console.error("craft/products/tryck/put", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte spara trycket." }, { status: 500 });
  }
}
