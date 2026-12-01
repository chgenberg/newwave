import sharp from "sharp";
import { cachedImage, garmentArt, readSpec } from "@/lib/poc/build";
import { getClubProduct } from "@/lib/poc/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Klubbproduktens tryck som PNG med genomskinlig bakgrund – samma motiv som tryckfilen, i visningsstorlek.
 * 3D-vyn lägger det på plagget. `GET /api/v1/nwg/tryck/<klubbproduktens id>.png`.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ fil: string }> }) {
  const { fil } = await ctx.params;
  const id = /^([A-Za-z0-9-]{1,60})\.png$/.exec(fil)?.[1];
  if (!id) return new Response(null, { status: 404 });
  try {
    const p = await getClubProduct(id);
    const spec = p?.kind === "plagg" ? readSpec(p.spec) : null;
    if (!p || !spec || spec.kind !== "plagg") return new Response(null, { status: 404 });
    const png = await cachedImage(["nwg-tryck", 1, p.id, spec], async () => {
      const art = await garmentArt(spec, 1400);
      return art ? sharp(art.png).resize(1400, 1400, { fit: "inside", withoutEnlargement: true }).png().toBuffer() : null;
    });
    if (!png) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "private, max-age=3600" } });
  } catch (e) {
    console.error("nwg/tryck", id, e instanceof Error ? e.message : e);
    return new Response(null, { status: 500 });
  }
}
