import { z } from "zod";
import { gaAttAngra, gallande } from "@/lib/delar/lagring";
import { DelarSchema, rensaDelar } from "@/lib/delar/regler";
import { delarnaPa, Plagget } from "@/lib/delar/utkast";
import { behorigFran } from "@/lib/konto/atkomst";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { getDesign } from "@/lib/poc/store";
import type { Design } from "@/lib/poc/types";

export const maxDuration = 60;

const Body = Plagget.extend({
  /** En sparad design, eller ett wordmark som ännu inte sparats som design. */
  designId: z.string().max(40).optional(),
  template: z.string().regex(/^[a-z0-9-]{2,40}$/).optional(),
  /** Ändringarna att visa utan att spara; saknas = som designen är sparad för klubben. */
  delar: z.union([DelarSchema, z.null()]).optional(),
});

/**
 * Tryckets delar på en klubbs plagg (krav U2 3.3): motivet, var varje rad och märke ligger, färgerna, måtten och det
 * som inte går att tillverka – med de sparade ändringarna, eller med `delar` utan att spara något. `alla` och `egna`
 * är det som är sparat för alla klubbar och för klubben (saknas när klubben följer den för alla).
 */
export async function POST(req: Request) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || (!parsed.data.designId && !parsed.data.template)) return Response.json({ error: "Ogiltig ändring." }, { status: 400 });
  const { designId, template, delar, ...plagget } = parsed.data;
  if (!(await tillatnaKlubbar(vem.companyId, [plagget.klubb])).length) return Response.json({ error: "Klubben hör inte till bolaget." }, { status: 403 });
  const design: Design | null = designId ? await getDesign(designId, vem.companyId) : { id: "forhandsvisning", name: "Förhandsvisning", source: { type: "ordmall", template: template! }, createdAt: new Date(0).toISOString() };
  if (!design) return Response.json({ error: "Designen finns inte." }, { status: 404 });
  try {
    const [lage, sparade, angra] = await Promise.all([delarnaPa(design, plagget, vem.companyId, delar === undefined ? undefined : rensaDelar(delar)), designId ? gallande(designId) : [], designId ? gaAttAngra(designId, plagget.klubb) : { alla: 0, klubb: 0 }]);
    if (!lage) return Response.json({ error: "Trycket går inte att ändra på den här produkten." }, { status: 400 });
    const egna = sparade.find((r) => r.clubId === plagget.klubb);
    return Response.json({ ...lage, alla: sparade.find((r) => !r.clubId)?.delar ?? null, ...(egna ? { egna: egna.delar } : {}), angra });
  } catch (e) {
    console.error("craft/delar", designId ?? template, plagget.klubb, e instanceof Error ? e.message : e);
    return Response.json({ error: "Trycket gick inte att rita." }, { status: 500 });
  }
}
