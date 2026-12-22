import { z } from "zod";
import { logga } from "@/lib/handelser/logg";
import { halsdukFran } from "@/lib/halsduk/atkomst";
import { arFel, kopplaHalsduk } from "@/lib/halsduk/lager";
import { publiceringsSparr } from "@/lib/konto/atkomst";
import { shopOrigin } from "@/lib/poc/content";
import { ersattIShopparna, versionskedja } from "@/lib/poc/versioner";

export const maxDuration = 300;

/** `ersatt`: byt också de äldre versionerna i klubbarnas shoppar mot halsduken som den är nu. */
const Body = z.object({ ersatt: z.boolean().optional() });

/**
 * Gör den sparade halsduken till en design i klubbflödet, eller en ny version av den när halsduken ändrats. Därefter
 * väljs klubben, visas och publiceras den som alla andra designer. Med `ersatt` byts den i shopparna som redan har den.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = Body.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return Response.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  if (p.data.ersatt) {
    const sparr = await publiceringsSparr(req, "shoppar");
    if (sparr) return sparr;
  }
  const vem = await halsdukFran(req, p.data.ersatt ? "publicera" : ["design", "publicera"]);
  if (vem instanceof Response) return vem;
  const { id } = await ctx.params;
  try {
    const r = await kopplaHalsduk(id, vem.companyId);
    if (arFel(r)) return Response.json({ error: r.fel }, { status: r.status });
    const av = { id: vem.userId, namn: vem.namn };
    if (r.ny) await logga({ handelse: "ny_version", vem: av, companyId: vem.companyId, designId: r.design.id, detalj: { halsduk: id } });
    if (!p.data.ersatt) return Response.json({ designId: r.design.id });
    let klubbar = 0;
    const stoppade: { skal?: string }[] = [];
    for (const v of await versionskedja(r.design.id, vem.companyId)) {
      if (v.id === r.design.id || !v.publicerade) continue;
      const e = await ersattIShopparna(v.id, r.design.id, vem.companyId, { vem: vem.userId, origin: shopOrigin(req) });
      klubbar += e?.klubbar ?? 0;
      stoppade.push(...(e?.stoppade ?? []));
      if (e) await logga({ handelse: "ny_version", vem: av, companyId: vem.companyId, designId: r.design.id, detalj: { fran: v.id, ersattIShopparna: true, klubbar: e.klubbar, produkter: e.publicerade, gamla: "bort" } });
    }
    return Response.json({ designId: r.design.id, klubbar, stoppade: stoppade.length });
  } catch (e) {
    console.error("craft/halsdukar/koppla", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte lägga in halsduken i flödet." }, { status: 500 });
  }
}
