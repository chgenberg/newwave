import { logga } from "@/lib/handelser/logg";
import { z } from "zod";
import { godkannAiMaterial } from "@/lib/ai/godkann";
import { behorigFran } from "@/lib/konto/atkomst";
import { getDraft } from "@/lib/poc/content";
import { aterkallaMaterial, godkannMaterial, type GodkannFormat, godkantMaterial, isGodkannFormat, lasAiBildFormat } from "@/lib/poc/material";

const Body = z.object({ format: z.custom<GodkannFormat>(isGodkannFormat), godkand: z.boolean(), /** Stämpeln av det som visades (lib/poc/stampel.ts). */ sett: z.string().max(64).optional() });

/** Godkänner eller återkallar ett format eller en AI-bild i klubbens material (krav 8.4). Kräver behörigheten att godkänna. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "godkanna");
  if (!vem) return Response.json({ error: "Logga in med behörighet att godkänna." }, { status: 401 });
  const { id } = await ctx.params;
  const draft = await getDraft(id, vem.companyId).catch(() => null);
  if (!draft) return Response.json({ error: "Materialet finns inte." }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Okänt format." }, { status: 400 });
  if (parsed.data.godkand) {
    // Det AI gjort godkänns bara av den som sett det: då följer stämpeln av det som visades med.
    const { format } = parsed.data;
    if (!parsed.data.sett && (lasAiBildFormat(format) || (draft.ai && (format === "texter" || format === "nyhetsbrev")))) return Response.json({ error: "Titta på innehållet innan du godkänner det." }, { status: 400 });
    if (!(await godkannMaterial(draft.id, parsed.data.format, vem.userId, parsed.data.sett))) return Response.json({ error: "Materialet har ändrats sedan sidan öppnades. Ladda om och titta igen." }, { status: 409 });
  } else await aterkallaMaterial(draft.id, parsed.data.format);
  if (parsed.data.godkand) await godkannAiMaterial(draft, [parsed.data.format], vem);
  await logga({ handelse: "material_godkant", vem: { id: vem.userId, namn: vem.namn }, companyId: vem.companyId, designId: draft.designId, clubId: draft.clubId, detalj: { format: parsed.data.format, godkand: parsed.data.godkand, utkast: draft.id } });
  return Response.json({ godkanda: Object.fromEntries((await godkantMaterial([draft.id])).get(draft.id) ?? []) });
}
