import { vemFran } from "@/lib/handelser/vem";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { kvitteraLarm } from "@/lib/koppling/larm";
import { roleFromRequest } from "@/lib/poc/auth";

/** Någon i personalen har tagit hand om larmet. Kommer felet igen blir det ett nytt larm. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  return (await kvitteraLarm(id, bolag, (await vemFran(req)).namn)) ? Response.json({ ok: true }) : Response.json({ error: "Larmet finns inte." }, { status: 404 });
}
