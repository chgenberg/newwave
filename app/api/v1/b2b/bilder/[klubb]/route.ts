import { ordrarFran } from "@/lib/b2b/insyn";
import { klubbensZip } from "@/lib/bildmallar/korning";
import { FORMATEN, isFormat } from "@/lib/bildmallar/motor";
import { tillatnaKlubbar } from "@/lib/konto/repo";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Klubbens godkända produktbilder i de valda formaten (`format=webbshop,story`), för den som når klubben i portalen. */
export async function GET(req: Request, ctx: { params: Promise<{ klubb: string }> }) {
  const vem = await ordrarFran(req);
  if (!vem) return new Response("Logga in.", { status: 401 });
  const { klubb } = await ctx.params;
  const far = vem.insyn ? vem.insyn.klubbar.includes(klubb) : (await tillatnaKlubbar(vem.v.companyId, [klubb])).length > 0;
  if (!far) return new Response("Hittades inte", { status: 404 });
  const valda = (new URL(req.url).searchParams.get("format") ?? "").split(",").filter(isFormat);
  const z = await klubbensZip(vem.v.companyId, klubb, valda.length ? valda : FORMATEN);
  if (!z) return new Response("Hittades inte", { status: 404 });
  return new Response(new Uint8Array(z.data), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${z.namn}"`, "Cache-Control": "private, no-store" } });
}
