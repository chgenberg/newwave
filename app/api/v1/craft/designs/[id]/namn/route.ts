import { z } from "zod";
import { logga } from "@/lib/handelser/logg";
import { behorigFran, publiceringsSparr, redigeringsSparr } from "@/lib/konto/atkomst";
import { namnLage, provaInstallning, typsnittetFinns } from "@/lib/namn/installning";
import { NamnNummerSchema } from "@/lib/namn/regler";
import { namnetsBild, plaggnr, sparaNamnval, taBortKlubbensNamnval } from "@/lib/namn/val";
import { SKU } from "@/lib/poc/catalog";
import { getClubProduct, getDesign, listClubProducts } from "@/lib/poc/store";

export const maxDuration = 120;

const Body = z.object({
  sku: z.string().regex(SKU),
  /** En klubb; saknas = alla klubbar med designen. */
  klubb: z.string().regex(/^[a-z0-9-]{1,80}$/).optional(),
  /** Tillvalet; null stänger av det. "alla" (bara för en klubb): klubben följer inställningen för alla igen. */
  val: z.union([NamnNummerSchema, z.null(), z.literal("alla")]),
});

/**
 * Namn och nummer på designens plagg (krav U1 2): plaggen med ytor och klubbar, inställningarna och typsnitten. Med
 * `?cp=<klubbprodukt>&val=<inställningen som JSON>` svaret är i stället bilden av den klubbens plagg, utan att något sparas.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const { id } = await ctx.params;
  if (!(await getDesign(id, vem.companyId))) return Response.json({ error: "Designen finns inte." }, { status: 404 });
  const q = new URL(req.url).searchParams;
  const cp = q.get("cp");
  if (!cp) return Response.json(await namnLage(id, vem.companyId));
  const val = NamnNummerSchema.safeParse(await Promise.resolve(q.get("val") ?? "").then(JSON.parse).catch(() => null));
  if (!val.success) return Response.json({ error: "Ogiltig inställning." }, { status: 400 });
  const p = await getClubProduct(cp, vem.companyId);
  if (!p || p.designId !== id) return Response.json({ error: "Produkten finns inte." }, { status: 404 });
  for (const d of [val.data.namn, val.data.nummer]) if (d && !(await typsnittetFinns(d.typsnitt, vem.companyId))) return Response.json({ error: "Typsnittet finns inte." }, { status: 400 });
  try {
    const r = await namnetsBild(p, { namn: q.get("namn"), nummer: q.get("nummer") }, vem.companyId, 720, val.data);
    if ("fel" in r) return Response.json({ error: r.fel }, { status: r.status });
    return new Response(new Uint8Array(r.bild), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=600" } });
  } catch (e) {
    console.error("craft/designs/namn", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Bilden gick inte att göra." }, { status: 500 });
  }
}

/** Sparar tillvalet för ett plagg. Ligger plagget i en shop ändras det som säljs där, och då krävs rätten att publicera. */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const nej = await redigeringsSparr(req);
  const vem = await behorigFran(req, ["design", "publicera"]);
  if (!vem) return nej ?? Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Kontrollera storleken, ytan och typsnittet." }, { status: 400 });
  const { sku, klubb, val } = parsed.data;
  const { id } = await ctx.params;
  if (!(await getDesign(id, vem.companyId))) return Response.json({ error: "Designen finns inte." }, { status: 404 });
  if (!plaggnr(sku)) return Response.json({ error: "Namn och nummer finns för New Waves plagg med tryck." }, { status: 400 });
  if (val === "alla" && !klubb) return Response.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  const iShop = (await listClubProducts({ designId: id, bolag: vem.companyId, status: "publicerad", ...(klubb ? { clubId: klubb } : {}) })).some((p) => p.sku === sku);
  const sparr = iShop ? await publiceringsSparr(req) : nej;
  if (sparr) return sparr;
  try {
    let provning = null;
    if (val === "alla") await taBortKlubbensNamnval(id, sku, klubb!);
    else {
      const r = val ? await provaInstallning(id, sku, val, vem.companyId, klubb) : null;
      if (r && "fel" in r) return Response.json({ error: r.fel }, { status: 422 });
      provning = r;
      await sparaNamnval({ designId: id, sku, clubId: klubb, val, bolag: vem.companyId, vem: vem.userId });
    }
    await logga({ handelse: "namn_nummer", vem: { id: vem.userId, namn: vem.namn }, companyId: vem.companyId, designId: id, clubId: klubb, detalj: { sku, val: val === "alla" ? "som för alla" : (val ?? "av") } });
    return Response.json({ ...(await namnLage(id, vem.companyId)), ...(provning ? { provning } : {}) });
  } catch (e) {
    console.error("craft/designs/namn/put", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte spara namn och nummer." }, { status: 500 });
  }
}
