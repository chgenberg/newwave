import { hamtaMall } from "@/lib/bildmallar/mallar";
import { behorigFran } from "@/lib/konto/atkomst";

/** Mallens ytor, för den som kopierar dem till ett liknande foto. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in." }, { status: 401 });
  const m = await hamtaMall((await ctx.params).id, vem.companyId);
  if (!m) return Response.json({ fel: "Mallen finns inte." }, { status: 404 });
  return Response.json({ ytor: m.ytor, bredd: m.bredd, hojd: m.hojd }, { headers: { "Cache-Control": "private, no-store" } });
}
