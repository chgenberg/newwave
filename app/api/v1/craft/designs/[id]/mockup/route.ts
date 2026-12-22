import { lasJusteringParam } from "@/lib/tryck/justering";
import { farSeArtikel, farSeDesign, farSeKlubb } from "@/lib/koppling/bildatkomst";
import { nwgStampel } from "@/lib/nwg/bas";
import { catalogProduct } from "@/lib/poc/catalog";
import { cachedImage, designById, fileMockup, mockupKlubb } from "@/lib/poc/build";

export const maxDuration = 60;

const SIZES = new Set([480, 800, 1200]);

/** Ett uppladdat konstverk som klubbens eget på plagget: i klubbens färger och med klubbens märke. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const size = Number(q.get("s") ?? 800);
  const sku = q.get("p") ?? "";
  const zon = /^[a-z-]{1,12}$/.test(q.get("z") ?? "") ? q.get("z")! : undefined;
  // Trycket mindre eller flyttat inom ytan (krav 3.3).
  const j = lasJusteringParam(q.get("j"));
  if (!SIZES.has(size) || catalogProduct(sku)?.kind !== "plagg") return new Response("Ogiltig förfrågan", { status: 400 });
  const [design, klubb] = await Promise.all([designById(id).catch(() => null), mockupKlubb(q, req.url)]);
  const club = klubb?.club;
  if (!design || design.source.type !== "fil" || !club || !(await farSeKlubb(req, club.id)) || !(await farSeArtikel(req, sku, club.id)) || !(await farSeDesign(req, design.id, club.id))) return new Response("Hittades inte", { status: 404 });
  try {
    const jpg = await cachedImage(["fil", design.id, design.createdAt, club.id, club.logo, club.colors, sku, size, ...nwgStampel(sku), ...(zon ? [zon] : []), ...(j ? [j] : []), ...(klubb.profil ? [klubb.profil] : [])], () => fileMockup(design, club.id, sku, size, undefined, zon, j, klubb.profil, club));
    if (!jpg) return new Response("Hittades inte", { status: 404 });
    return new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=604800" } });
  } catch (e) {
    console.error("craft/designs/mockup", id, e instanceof Error ? e.message : e);
    return new Response("Kunde inte rita mockupen", { status: 500 });
  }
}
