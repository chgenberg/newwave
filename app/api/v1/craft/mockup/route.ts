import { lasJusteringParam } from "@/lib/tryck/justering";
import { cachedImage, designById, garmentMockup, pocClub, variantFromQuery } from "@/lib/poc/build";
import { farSeDesign } from "@/lib/koppling/bildatkomst";
import { nwgStampel } from "@/lib/nwg/bas";
import { catalogProduct } from "@/lib/poc/catalog";

export const maxDuration = 60;

const SIZES = new Set([480, 800, 1200]);
const TEMPLATE = /^[a-z0-9-]{2,40}$/;
const COLOR = /^[0-9A-Fa-f]{6}$/;

/**
 * Plagget i klubbens färg (eller den Craft valt), med designen ritad för den färgen: `t=` ett wordmark, `d=` en
 * uppladdad design. `g` är plaggets färg utan #, `m` och `u` wordmarkets huvudrad och underrad i en variant. Ritas en
 * gång och sparas.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const size = Number(q.get("s") ?? 800);
  const [sku, t, d, g] = [q.get("p") ?? "", q.get("t"), q.get("d"), q.get("g") ?? ""];
  if (!SIZES.has(size) || catalogProduct(sku)?.kind !== "plagg" || !COLOR.test(g) || (!t && !d) || (t && !TEMPLATE.test(t))) return new Response("Ogiltig förfrågan", { status: 400 });
  const garment = `#${g.toUpperCase()}`;
  const variant = t ? variantFromQuery(q) : undefined;
  // Ytan trycket ligger i, när den är vald för plaggets färg (New Waves blankplagg).
  const zon = /^[a-z-]{1,12}$/.test(q.get("z") ?? "") ? q.get("z")! : undefined;
  // Trycket mindre eller flyttat inom ytan (krav 3.3).
  const j = lasJusteringParam(q.get("j"));
  const [club, design] = await Promise.all([pocClub(q.get("c") ?? ""), d ? designById(d).catch(() => null) : null]);
  if (!club || (d && (design?.source.type !== "fil" || !(await farSeDesign(req, design.id, club.id))))) return new Response("Hittades inte", { status: 404 });
  try {
    const source = design ? { design } : { template: t! };
    const key = design ? ["fil", design.id, design.createdAt] : ["ordmall", t];
    const jpg = await cachedImage(["plaggfarg", ...key, club.id, club.name, club.logo, club.colors, sku, garment, size, ...(variant ? [variant] : []), ...nwgStampel(sku), ...(zon ? [zon] : []), ...(j ? [j] : [])], () => garmentMockup(source, club.id, sku, garment, size, variant, zon, j));
    if (!jpg) return new Response("Hittades inte", { status: 404 });
    return new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=604800" } });
  } catch (e) {
    console.error("craft/mockup", club.id, sku, e instanceof Error ? e.message : e);
    return new Response("Kunde inte rita mockupen", { status: 500 });
  }
}
