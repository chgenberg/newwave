import { z } from "zod";
import { skapaKalla } from "@/lib/forsaljning/kallor";
import { kravFran } from "@/lib/konto/atkomst";
import { logga } from "@/lib/konto/repo";

/** Ansluter ett system som skickar försäljning. Bara administratören. Nyckeln står i svaret och visas aldrig igen. */
export async function POST(req: Request) {
  const vem = await kravFran(req, ["anvandare"], "Bara administratören kan ansluta ett system.");
  if (vem instanceof Response) return vem;
  const v = z.object({ namn: z.string().trim().min(1).max(80) }).safeParse(await req.json().catch(() => null));
  if (!v.success) return Response.json({ error: "Ge systemet ett namn." }, { status: 400 });
  const av = vem.roll ? vem.userId : null;
  const { kalla, nyckel } = await skapaKalla(vem.companyId, v.data.namn, av);
  await logga({ userId: av, companyId: vem.companyId, action: "forsaljning_kalla", target: kalla.id, detail: { namn: kalla.namn } });
  return Response.json({ kalla, nyckel }, { status: 201 });
}
