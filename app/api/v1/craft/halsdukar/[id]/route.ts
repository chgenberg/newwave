import { z } from "zod";
import { readJson } from "@/lib/demoLimit";
import { halsdukFran } from "@/lib/halsduk/atkomst";
import { andraHalsduk, arFel, halsduken, HalsdukIn, MAX_HALSDUK, taBortHalsduk } from "@/lib/halsduk/lager";
import { logga } from "@/lib/konto/repo";

export const maxDuration = 120;

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ namn: z.string().trim().min(1).max(60).optional(), halsduk: HalsdukIn.optional(), version: z.number().int().positive().optional() }).refine((b) => b.namn !== undefined || b.halsduk);
const borta = () => Response.json({ error: "Halsduken finns inte längre." }, { status: 404 });

/** En sparad halsduk med det som behövs för att öppna den igen. */
export async function GET(req: Request, ctx: Ctx) {
  const vem = await halsdukFran(req);
  if (vem instanceof Response) return vem;
  const h = await halsduken((await ctx.params).id, vem.companyId);
  return h ? Response.json({ halsduk: h }) : borta();
}

/** Nytt namn, eller en ändrad halsduk (en ny version, stickad och kontrollerad igen). */
export async function PATCH(req: Request, ctx: Ctx) {
  const vem = await halsdukFran(req, "design");
  if (vem instanceof Response) return vem;
  const body = await readJson(req, MAX_HALSDUK);
  if (body === undefined) return Response.json({ error: "Halsduken är för stor. Välj ett mindre foto." }, { status: 413 });
  const p = Body.safeParse(body);
  if (!p.success) return Response.json({ error: "Halsduken går inte att läsa." }, { status: 400 });
  try {
    const r = await andraHalsduk((await ctx.params).id, vem.companyId, vem.userId, p.data);
    if (arFel(r)) return Response.json({ error: r.fel }, { status: r.status });
    await logga({ userId: vem.userId, companyId: vem.companyId, action: "halsduk_andrad", target: r.id, detail: { namn: r.namn, version: r.version } });
    return Response.json({ halsduk: r });
  } catch (e) {
    console.error("craft/halsdukar/andra", e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte spara halsduken." }, { status: 500 });
  }
}

/** Tar bort halsduken ur listan. Det som redan är publicerat står kvar. */
export async function DELETE(req: Request, ctx: Ctx) {
  const vem = await halsdukFran(req, "design");
  if (vem instanceof Response) return vem;
  const { id } = await ctx.params;
  if (!(await taBortHalsduk(id, vem.companyId))) return borta();
  await logga({ userId: vem.userId, companyId: vem.companyId, action: "halsduk_borttagen", target: id });
  return Response.json({ ok: true });
}
