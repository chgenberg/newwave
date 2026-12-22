import { vemFran } from "@/lib/handelser/vem";
import { kravFran } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { kvitteraLarm, LARM_RATT } from "@/lib/koppling/larm";

/** Någon i personalen som arbetar i flödet har tagit hand om larmet; en läsare ser det bara. Kommer felet igen blir det ett nytt larm. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await kravFran(req, LARM_RATT, "Du får inte ta bort larm.");
  if (vem instanceof Response) return vem;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  return (await kvitteraLarm(id, bolag, (await vemFran(req)).namn)) ? Response.json({ ok: true }) : Response.json({ error: "Larmet finns inte." }, { status: 404 });
}
