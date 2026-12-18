import { behorigFran } from "@/lib/konto/atkomst";
import { zip } from "@/lib/bildmallar/korning";
import { FORMATEN, isFormat } from "@/lib/bildmallar/motor";

export const maxDuration = 300;

/** De godkända bilderna i de valda formaten (`format=webbshop,story`), en mapp per klubb. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return new Response("Logga in.", { status: 401 });
  const { id } = await ctx.params;
  const valda = (new URL(req.url).searchParams.get("format") ?? "").split(",").filter(isFormat);
  const z = await zip(id, vem.companyId, valda.length ? valda : FORMATEN);
  if (!z) return new Response("Hittades inte", { status: 404 });
  return new Response(new Uint8Array(z), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="bilder-${id}.zip"`, "Cache-Control": "private, no-store" },
  });
}
