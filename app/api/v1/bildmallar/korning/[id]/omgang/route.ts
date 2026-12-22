import { feltext } from "@/lib/fel";
import { behorigFran } from "@/lib/konto/atkomst";
import { korOmgang } from "@/lib/bildmallar/korning";

export const maxDuration = 300;

/** Ritar nästa omgång klubbar i körningen; sidan frågar igen tills inget är kvar. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    return Response.json(await korOmgang(id, vem.companyId));
  } catch (e) {
    return Response.json({ fel: feltext(e, "bildmallar/omgang", "Körningen stannade.") }, { status: 400 });
  }
}
