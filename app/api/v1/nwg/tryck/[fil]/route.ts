import sharp from "sharp";
import { roleFromRequest } from "@/lib/poc/auth";
import { cachedImage, garmentArt, type GarmentSpec, mockupKlubb, readSpec } from "@/lib/poc/build";
import { getClubProduct } from "@/lib/poc/store";
import { farSeDesign, farSeKlubb, farSeProdukt } from "@/lib/koppling/bildatkomst";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Klubbproduktens tryck som PNG med genomskinlig bakgrund – samma motiv som tryckfilen, i visningsstorlek.
 * 3D-vyn lägger det på plagget. `GET /api/v1/nwg/tryck/<klubbproduktens id>.png`.
 *
 * Förhandsvisningen, innan produkten är sparad: `GET /api/v1/nwg/tryck/forhandsvisning.png?spec=<specifikationen som
 * base64url>` (`tryckUrlSpec` i lib/nwg/tre.ts). Kräver Crafts inloggning. Motivet ritas alltid av servern ur
 * specifikationens klubb och design – adressen kan inte bära en egen bild.
 */
export async function GET(req: Request, ctx: { params: Promise<{ fil: string }> }) {
  const { fil } = await ctx.params;
  const id = /^([A-Za-z0-9-]{1,60})\.png$/.exec(fil)?.[1];
  if (!id) return new Response(null, { status: 404 });
  try {
    let spec: GarmentSpec | null = null;
    if (id === "forhandsvisning") {
      if (!(await roleFromRequest(req, "craft"))) return new Response(null, { status: 401 });
      const raw = new URL(req.url).searchParams.get("spec") ?? "";
      if (!raw || raw.length > 6000) return new Response(null, { status: 400 });
      const parsed = (() => {
        try {
          return readSpec(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Record<string, unknown>);
        } catch {
          return null;
        }
      })();
      // Klubben läses ur registret, inte ur adressen: bara klubbens id, plaggets färg och designen följer med utifrån.
      // En sparad klubb (`profil`) är bara en nyckel till det servern själv har sparat för klubben.
      const klubb = parsed?.kind === "plagg" && typeof parsed.club?.id === "string" ? await mockupKlubb(new URLSearchParams({ c: parsed.club.id, ...(typeof parsed.profil === "string" ? { pf: parsed.profil } : {}) })) : null;
      const club = klubb?.club;
      if (club && !(await farSeKlubb(req, club.id))) return new Response(null, { status: 404 });
      if (club && parsed?.kind === "plagg" && parsed.design?.type === "fil" && !(await farSeDesign(req, String(parsed.design.id), club.id))) return new Response(null, { status: 404 });
      if (parsed?.kind === "plagg" && club && /^#[0-9A-Fa-f]{6}$/.test(parsed.product?.garment ?? "") && (parsed.design?.type === "fil" || /^[a-z0-9-]{2,40}$/.test(parsed.design?.wordmark?.template ?? "")))
        spec = { ...parsed, club: { id: club.id, name: club.name, colors: club.colors, logo: club.logo } };
    } else {
      const p = await getClubProduct(id, null);
      if (!p || !(await farSeProdukt(req, p))) return new Response(null, { status: 404 });
      const saved = p.kind === "plagg" ? readSpec(p.spec) : null;
      spec = saved?.kind === "plagg" ? saved : null;
    }
    if (!spec) return new Response(null, { status: 404 });
    const png = await cachedImage(["nwg-tryck", 1, id === "forhandsvisning" ? "" : id, spec], async () => {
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
