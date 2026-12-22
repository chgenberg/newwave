import sharp from "sharp";
import { grafikFil } from "@/lib/bildmallar/motiv";
import { behorigFran } from "@/lib/konto/atkomst";

/** En uppladdad grafik i liten storlek, till valet i verktyget. */
export async function GET(req: Request, ctx: { params: Promise<{ grafik: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return new Response("Logga in.", { status: 401 });
  const fil = await grafikFil((await ctx.params).grafik, vem.companyId);
  if (!fil) return new Response("Hittades inte", { status: 404 });
  const webp = await sharp(fil).resize({ width: 320, height: 320, fit: "inside", withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
  return new Response(new Uint8Array(webp), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400, immutable" } });
}
