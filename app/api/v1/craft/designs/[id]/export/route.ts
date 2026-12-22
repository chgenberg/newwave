import { designExport, MAX_DIREKT } from "@/lib/export";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { publicOrigin } from "@/lib/origin";
import { roleFromRequest } from "@/lib/poc/auth";
import { query } from "@/lib/poc/db";

export const maxDuration = 300;

/**
 * Designens exportpaket i öppna format (lib/export.ts, leverantörssvaret 8.5, 8.6), som zip. En stor design görs i
 * bakgrunden i stället: då leder svaret till exportsidan med designen vald.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return new Response("Logga in som Craft.", { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  try {
    const [{ n }] = await query<{ n: number }>("SELECT count(*)::int AS n FROM club_products c JOIN designs d ON d.id = c.design_id WHERE d.id = $1 AND d.company_id = $2", [id, bolag]);
    if (n > MAX_DIREKT) return Response.redirect(`${publicOrigin(req)}/newwave/craft/export?design=${encodeURIComponent(id)}`, 303);
    const e = await designExport(id, bolag);
    if (!e) return new Response("Designen finns inte.", { status: 404 });
    return new Response(new Uint8Array(e.zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${e.namn}"`, "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("craft/designs/export", id, err instanceof Error ? err.message : err);
    return new Response("Exportpaketet gick inte att göra.", { status: 500 });
  }
}
