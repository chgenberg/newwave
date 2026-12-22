import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { shopifyCsv } from "@/lib/koppling/flode";
import { kanal } from "@/lib/koppling/kanaler";
import { publicOrigin } from "@/lib/origin";
import { roleFromRequest } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Kanalens produkter som en CSV-fil i Shopifys importformat, för den som laddar upp dem för hand. För personalen. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const k = await kanal((await ctx.params).id, bolag);
  if (!k || k.typ !== "flode") return Response.json({ error: "Kanalen finns inte." }, { status: 404 });
  const namn = k.namn.normalize("NFD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "kanal";
  return new Response(shopifyCsv(k, publicOrigin(req), k.namn), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${namn}-shopify.csv"`, "Cache-Control": "private, no-store" } });
}
