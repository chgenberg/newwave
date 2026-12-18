import { designExport } from "@/lib/export";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";

export const maxDuration = 300;

/** Designens exportpaket i öppna format (lib/export.ts, leverantörssvaret 8.5, 8.6), som zip. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return new Response("Logga in som Craft.", { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  try {
    const e = await designExport(id, bolag);
    if (!e) return new Response("Designen finns inte.", { status: 404 });
    return new Response(new Uint8Array(e.zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${e.namn}"`, "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("craft/designs/export", id, err instanceof Error ? err.message : err);
    return new Response("Exportpaketet gick inte att göra.", { status: 500 });
  }
}
