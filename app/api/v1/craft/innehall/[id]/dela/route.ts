import { logga } from "@/lib/handelser/logg";
import { behorigFran } from "@/lib/konto/atkomst";
import { getDraft } from "@/lib/poc/content";
import { delningslank, godkantMaterial } from "@/lib/poc/material";

/**
 * Delningslänken till klubbens material (krav 8.4): gäller i 30 dagar och visar bara det godkända. Svar: `{ url,
 * utgar, godkanda }`. Kräver behörigheten att publicera.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "publicera");
  if (!vem) return Response.json({ error: "Logga in med behörighet att publicera." }, { status: 401 });
  const { id } = await ctx.params;
  const draft = await getDraft(id, vem.companyId).catch(() => null);
  if (!draft) return Response.json({ error: "Materialet finns inte." }, { status: 404 });
  const godkanda = [...((await godkantMaterial([draft.id])).get(draft.id)?.keys() ?? [])];
  if (!godkanda.length) return Response.json({ error: "Godkänn minst ett format först." }, { status: 409 });
  const { url, utgar } = delningslank(draft.id);
  await logga({ handelse: "material_delat", vem: { id: vem.userId, namn: vem.namn }, companyId: vem.companyId, designId: draft.designId, clubId: draft.clubId, detalj: { format: godkanda, utgar, utkast: draft.id } });
  return Response.json({ url, utgar, godkanda });
}
