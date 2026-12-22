import sharp from "sharp";
import { frilagdMall, produktensCm } from "@/lib/bildmallar/grupp";
import { hamtaMall, mallFoto, UTGANGEN, utgangen } from "@/lib/bildmallar/mallar";
import { feltext } from "@/lib/fel";
import { behorigFran } from "@/lib/konto/atkomst";

export const maxDuration = 60;

/**
 * Mallens produkt utan bakgrund, till gruppen som byggs. Måtten följer med i huvudet `X-Matt` (JSON): höjden i
 * centimeter, null när den inte finns i underlaget, och bredd genom höjd.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in." }, { status: 401 });
  const { id } = await ctx.params;
  const [mall, foto] = await Promise.all([hamtaMall(id, vem.companyId), mallFoto(id, vem.companyId)]);
  if (!mall || !foto) return Response.json({ fel: "Mallen finns inte." }, { status: 404 });
  if (mall.grupp || mall.typ === "detalj") return Response.json({ fel: "Välj enskilda produkter, inte en grupp eller en detalj." }, { status: 400 });
  if (utgangen(mall)) return Response.json({ fel: UTGANGEN }, { status: 410 });
  try {
    const f = await frilagdMall(mall, foto.data);
    const webp = await sharp(f.png).resize({ width: 900, height: 900, fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
    const matt = { cm: await produktensCm(mall, f), kvot: Math.round((f.bredd / f.hojd) * 10_000) / 10_000 };
    return new Response(new Uint8Array(webp), { headers: { "Content-Type": "image/webp", "X-Matt": JSON.stringify(matt), "Cache-Control": "private, max-age=3600" } });
  } catch (e) {
    return Response.json({ fel: feltext(e, "bildmallar/frilagd", "Produkten gick inte att frilägga.") }, { status: 422 });
  }
}
