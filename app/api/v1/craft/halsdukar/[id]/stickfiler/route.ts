import JSZip from "jszip";
import { halsdukFran } from "@/lib/halsduk/atkomst";
import { halsdukensStickfiler } from "@/lib/halsduk/lager";

export const maxDuration = 120;

/** Den sparade halsdukens filer till stickeriet som en zip: samma som ur halsduksagenten och generatorn. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await halsdukFran(req);
  if (vem instanceof Response) return vem;
  const { id } = await ctx.params;
  try {
    const s = await halsdukensStickfiler(id, vem.companyId);
    if (!s) return Response.json({ error: "Halsduken finns inte längre." }, { status: 404 });
    const zip = new JSZip();
    for (const f of s.filer) zip.file(f.name, f.data);
    const ut = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    return new Response(Buffer.from(ut), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="stickfiler-${s.namn}.zip"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("craft/halsdukar/stickfiler", id, e instanceof Error ? e.message : e);
    return Response.json({ error: e instanceof Error && /^Halsduk/.test(e.message) ? `${e.message}.` : "Kunde inte skapa stickfilerna." }, { status: 500 });
  }
}
