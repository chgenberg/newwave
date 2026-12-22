import sharp from "sharp";
import { lasFoto } from "@/lib/egna/foto";
import { kravFran } from "@/lib/konto/atkomst";
import { PERSONAL } from "@/lib/konto/roller";

/** Fotot på en egen produkt, för bolagets personal. Med `?s=` i den storleken. Ett annat bolags foto finns inte. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await kravFran(req, ["anvandare", ...PERSONAL], "Du har inte rätt att se bolagets produkter.");
  if (vem instanceof Response) return vem;
  const foto = await lasFoto((await ctx.params).id);
  if (!foto || foto.companyId !== vem.companyId) return Response.json({ error: "Fotot finns inte." }, { status: 404 });
  const s = Math.round(Number(new URL(req.url).searchParams.get("s") ?? 0));
  const data = s >= 40 && s < 1800 ? await sharp(foto.data).resize(s, s).jpeg({ quality: 86 }).toBuffer() : foto.data;
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400", Vary: "Cookie" } });
}
