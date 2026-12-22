import { farSeDesign, farSeKlubb } from "@/lib/koppling/bildatkomst";
import { cachedImage, designById, mockupKlubb, scarfIdea, scarfKey, scarfPreview, scarfSpecFor, type ScarfSpec, variantFromQuery } from "@/lib/poc/build";
import { garnUrAdress } from "@/lib/halsduk/garn";
import type { Design } from "@/lib/poc/types";
import { ritklubb } from "@/lib/register/ritklubb";

export const maxDuration = 60;

const SIZES = new Set([480, 800]);
const TEMPLATE = /^[a-z0-9-]{2,40}$/;

/**
 * Förhandsbilden av klubbens stickade halsduk: samma mönster som stickfilen, ritad en gång och sparad. Med `t=` bär
 * halsduken wordmarket (med `m` och `u` i en variants texter), med `d=` den uppladdade designen som motiv; utan dem den
 * klassiska klubbhalsduken. `g` och `n` är färgpaketet och nivån (lib/halsduk/garn.ts).
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const size = Number(q.get("s") ?? 800);
  const [t, d] = [q.get("t"), q.get("d")];
  const klubb = await mockupKlubb(q, req.url);
  const club = klubb?.club;
  if (!club || !SIZES.has(size) || (t && !TEMPLATE.test(t)) || !(await farSeKlubb(req, club.id))) return new Response("Hittades inte", { status: 404 });
  try {
    const design: Design | null = t
      ? { id: "forhandsvisning", name: "Förhandsvisning", source: { type: "ordmall", template: t }, createdAt: new Date(0).toISOString() }
      : d
        ? await designById(d).catch(() => null)
        : null;
    if (d && !t && (!design || !(await farSeDesign(req, design.id, club.id)))) return new Response("Hittades inte", { status: 404 });
    const spec: ScarfSpec = design
      ? await scarfSpecFor(design, club, (klubb.profil && (await ritklubb(club.id, klubb.profil))) || undefined, t ? variantFromQuery(q) : undefined, klubb.profil, garnUrAdress(q))
      : { v: 1, kind: "halsduk", club, knitRef: club.registry ? `reg:${club.id}` : club.id, yarns: club.colors, idea: scarfIdea(club), design: { id: "", name: "" }, ...(klubb.profil ? { profil: klubb.profil } : {}) };
    const jpg = await cachedImage(["halsduk", ...scarfKey(spec), club.logo, size], () => scarfPreview(spec, size));
    if (!jpg) return new Response("Hittades inte", { status: 404 });
    return new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=604800" } });
  } catch (e) {
    console.error("craft/halsduk", club.id, e instanceof Error ? e.message : e);
    return new Response("Kunde inte rita halsduken", { status: 500 });
  }
}
