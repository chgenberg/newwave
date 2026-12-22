import { lasDelarParam } from "@/lib/delar/regler";
import { lasJusteringParam } from "@/lib/tryck/justering";
import { farSeArtikel, farSeDesign, farSeKlubb } from "@/lib/koppling/bildatkomst";
import { cachedImage, designById, egenProduktbild, egenRitningUr, egetMotivbild, garmentMockup, mockupKlubb, variantFromQuery } from "@/lib/poc/build";
import { lasTypsnittParam } from "@/lib/register/typsnitt";
import { nwgStampel } from "@/lib/nwg/bas";
import { catalogProduct } from "@/lib/poc/catalog";

export const maxDuration = 60;

const SIZES = new Set([480, 800, 1200]);
const TEMPLATE = /^[a-z0-9-]{2,40}$/;
const COLOR = /^[0-9A-Fa-f]{6}$/;

/**
 * Plagget i klubbens färg (eller den Craft valt), med designen ritad för den färgen: `t=` ett wordmark, `d=` en
 * uppladdad design. `g` är plaggets färg utan #, `m` och `u` wordmarkets huvudrad och underrad i en variant. Ritas en
 * gång och sparas. För en egen produkt (lib/egna) är `e` produktens version och `r` teknikens regler, och
 * `motiv=1` ger bara motivet, som det ligger i produktionsfilen. `pf` är klubben som den sparades med produkten
 * (lib/register/ritklubb.ts), `tf` klubbens typsnitt och `dl` tryckets delar som Craft ändrat (lib/delar/regler.ts).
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
  const typsnitt = t ? lasTypsnittParam(q.get("tf")) : undefined;
  const delar = lasDelarParam(q.get("dl"));
  const [klubb, design] = await Promise.all([mockupKlubb(q, req.url), d ? designById(d).catch(() => null) : null]);
  const club = klubb?.club;
  if (!club || !(await farSeKlubb(req, club.id)) || !(await farSeArtikel(req, sku, club.id)) || (d && (design?.source.type !== "fil" || !(await farSeDesign(req, design.id, club.id))))) return new Response("Hittades inte", { status: 404 });
  try {
    const source = design ? { design } : { template: t! };
    const sparad = { profil: klubb.profil, typsnitt, delar, klubb: club };
    // En egen produkt (lib/egna): ytan, tekniken och reglerna i produktens version avgör bilden.
    const egen = egenRitningUr(q, sku, klubb, source, garment, zon, variant, typsnitt, delar);
    const key = design ? ["fil", design.id, design.createdAt] : ["ordmall", t];
    const baraMotivet = q.get("motiv") === "1";
    if (baraMotivet && !egen) return new Response("Ogiltig förfrågan", { status: 400 });
    const jpg = egen && baraMotivet ? await cachedImage(["egen-motiv", 1, ...key, club.name, egen, size], () => egetMotivbild(egen, size)) : egen ? await cachedImage(["egen", 1, ...key, club.name, egen, size], () => egenProduktbild(egen, size)) : await cachedImage(["plaggfarg", ...key, club.id, club.name, club.logo, club.colors, sku, garment, size, ...(variant ? [variant] : []), ...nwgStampel(sku), ...(zon ? [zon] : []), ...(j ? [j] : []), ...(klubb.profil || typsnitt ? [{ profil: klubb.profil, typsnitt }] : []), ...(delar ? [{ delar }] : [])], () => garmentMockup(source, club.id, sku, garment, size, variant, zon, j, sparad));
    if (!jpg) return new Response("Hittades inte", { status: 404 });
    return new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=604800" } });
  } catch (e) {
    console.error("craft/mockup", club.id, sku, e instanceof Error ? e.message : e);
    return new Response("Kunde inte rita mockupen", { status: 500 });
  }
}
