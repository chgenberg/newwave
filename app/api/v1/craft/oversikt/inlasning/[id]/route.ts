import { angraInlasning } from "@/lib/forsaljning/inlasning";
import { kravFran } from "@/lib/konto/atkomst";
import { logga } from "@/lib/konto/repo";

export const maxDuration = 120;

/** Ångrar en inläsning: raderna tas bort och det de ersatte gäller igen. Bara administratören, och bara i sitt bolag. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const vem = await kravFran(req, ["anvandare"], "Bara administratören kan ångra en inläsning.");
  if (vem instanceof Response) return vem;
  const { id } = await params;
  const av = vem.roll ? vem.userId : null;
  if (!(await angraInlasning(vem.companyId, id, av))) return Response.json({ error: "Inläsningen finns inte, eller är redan ångrad." }, { status: 404 });
  await logga({ userId: av, companyId: vem.companyId, action: "forsaljning_angrad", target: id });
  return Response.json({ ok: true });
}
