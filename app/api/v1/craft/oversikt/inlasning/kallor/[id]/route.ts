import { z } from "zod";
import { bytNyckel, sattAktiv } from "@/lib/forsaljning/kallor";
import { kravFran } from "@/lib/konto/atkomst";
import { logga } from "@/lib/konto/repo";

const Andring = z.union([z.object({ aktiv: z.boolean() }), z.object({ nyNyckel: z.literal(true) })]);

/** Stänger av eller sätter på ett anslutet system, eller ger det en ny nyckel. Bara administratören, och bara i sitt bolag. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const vem = await kravFran(req, ["anvandare"], "Bara administratören kan ändra ett anslutet system.");
  if (vem instanceof Response) return vem;
  const v = Andring.safeParse(await req.json().catch(() => null));
  if (!v.success) return Response.json({ error: "Ändringen går inte att läsa." }, { status: 400 });
  const { id } = await params;
  const svar = "aktiv" in v.data ? ((await sattAktiv(vem.companyId, id, v.data.aktiv)) ? { ok: true } : null) : await bytNyckel(vem.companyId, id).then((nyckel) => (nyckel ? { nyckel } : null));
  if (!svar) return Response.json({ error: "Systemet finns inte." }, { status: 404 });
  await logga({ userId: vem.roll ? vem.userId : null, companyId: vem.companyId, action: "aktiv" in v.data ? (v.data.aktiv ? "forsaljning_kalla_pa" : "forsaljning_kalla_av") : "forsaljning_nyckel", target: id });
  return Response.json(svar);
}
