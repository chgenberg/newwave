import { Readable } from "node:stream";
import { behorigFran } from "@/lib/konto/atkomst";
import { korningenUtgangen, zipnamn, zipStrom } from "@/lib/bildmallar/korning";
import { UTGANGEN } from "@/lib/bildmallar/mallar";
import { FORMATEN, isFormat } from "@/lib/bildmallar/motor";

export const maxDuration = 300;

/** De godkända bilderna i de valda formaten (`format=webbshop,story`), en mapp per klubb. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return new Response("Logga in.", { status: 401 });
  const { id } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const valda = (q.get("format") ?? "").split(",").filter(isFormat);
  const del = Math.max(0, Math.floor(Number(q.get("del")) || 0)) || undefined;
  if (await korningenUtgangen(id, vem.companyId)) return new Response(UTGANGEN, { status: 410 });
  const z = await zipStrom(id, vem.companyId, valda.length ? valda : FORMATEN, del);
  if (!z) return new Response("Hittades inte", { status: 404 });
  return new Response(Readable.toWeb(z) as ReadableStream, {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${await zipnamn(id, vem.companyId, del)}"`, "Cache-Control": "private, no-store" },
  });
}
