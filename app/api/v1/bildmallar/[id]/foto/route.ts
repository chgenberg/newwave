import sharp from "sharp";
import { behorigFran } from "@/lib/konto/atkomst";
import { mallFoto } from "@/lib/bildmallar/mallar";

/** Mallens foto; med `w` nerskalat (listan och verktyget). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return new Response("Logga in.", { status: 401 });
  const { id } = await ctx.params;
  const f = await mallFoto(id, vem.companyId);
  if (!f) return new Response("Hittades inte", { status: 404 });
  const w = Math.min(2400, Math.max(0, Number(new URL(req.url).searchParams.get("w")) || 0));
  const data = w ? await sharp(f.data).resize({ width: w, withoutEnlargement: true }).jpeg({ quality: 84 }).toBuffer() : f.data;
  return new Response(new Uint8Array(data), { headers: { "Content-Type": w ? "image/jpeg" : f.typ, "Cache-Control": "private, max-age=3600" } });
}
