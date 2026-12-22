import { z } from "zod";
import { nyDetalj } from "@/lib/bildmallar/detalj";
import { feltext } from "@/lib/fel";
import { behorigFran } from "@/lib/konto/atkomst";

export const maxDuration = 60;

const andel = z.number().min(0).max(1);
const Body = z.object({ namn: z.string().trim().max(80).default(""), ruta: z.object({ x: andel, y: andel, w: z.number().min(0.02).max(1), h: z.number().min(0.02).max(1) }).refine((r) => r.x + r.w <= 1.001 && r.y + r.h <= 1.001) });

/** En närbild som egen mall, ur ett utsnitt av mallens foto (krav 16.6). Nekas när fotot är för litet. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in med behörighet att skapa designer." }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return Response.json({ fel: "Rita ett utsnitt på fotot." }, { status: 400 });
  try {
    const m = await nyDetalj({ companyId: vem.companyId, mall: (await ctx.params).id, namn: b.data.namn, ruta: b.data.ruta }, vem.userId);
    return Response.json({ id: m.id });
  } catch (e) {
    return Response.json({ fel: feltext(e, "bildmallar/detalj", "Närbilden gick inte att göra.") }, { status: 422 });
  }
}
