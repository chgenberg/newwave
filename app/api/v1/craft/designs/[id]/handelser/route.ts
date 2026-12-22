import { designHandelser, somCsv } from "@/lib/handelser/logg";
import { designAi } from "@/lib/historik/designAi";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";
import { getDesign } from "@/lib/poc/store";

/**
 * Designens händelselogg (leverantörssvaret 5.6): designen, dess versioner och dess klubbprodukter, äldst först.
 * `format=csv` eller `format=json` laddar ner den som fil; utan format är svaret JSON till gränssnittet.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const design = await getDesign(id, bolag);
  if (!design) return Response.json({ error: "Designen finns inte." }, { status: 404 });
  const [rader, ai] = await Promise.all([designHandelser(id, bolag), designAi(id, bolag)]);
  const format = new URL(req.url).searchParams.get("format");
  const namn = `handelser-${design.name.toLowerCase().replace(/[åä]/g, "a").replace(/ö/g, "o").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || id}`;
  if (format === "csv") return new Response(somCsv(rader), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${namn}.csv"`, "Cache-Control": "no-store" } });
  if (format === "json")
    return new Response(JSON.stringify({ design: { id: design.id, namn: design.name }, skapad: new Date().toISOString(), ai, handelser: rader }, null, 2), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${namn}.json"`, "Cache-Control": "no-store" },
    });
  return Response.json({ handelser: rader, ai });
}
