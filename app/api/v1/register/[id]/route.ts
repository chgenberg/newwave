import { behorigFran } from "@/lib/konto/atkomst";
import { granskning } from "@/lib/register/granskning";
import { farSe, klubbUr } from "@/lib/register/svar";

/** Klubben som den granskas: uppgifterna, märket och det som ändrats sedan den godkändes. För den som ändrar eller godkänner. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await farSe(req);
  if (vem instanceof Response) return vem;
  const id = await klubbUr(vem, (await ctx.params).id);
  if (id instanceof Response) return id;
  const [andra, godkanna] = await Promise.all([behorigFran(req, "register"), behorigFran(req, "godkanna")]);
  const g = await granskning(id, { andra: Boolean(andra), godkanna: Boolean(godkanna) });
  return g ? Response.json(g, { headers: { "Cache-Control": "private, no-store" } }) : Response.json({ error: "Klubben finns inte." }, { status: 404 });
}
