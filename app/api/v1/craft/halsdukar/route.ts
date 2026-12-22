import { z } from "zod";
import { readJson } from "@/lib/demoLimit";
import { halsdukFran } from "@/lib/halsduk/atkomst";
import { arFel, halsdukar, HalsdukIn, kopieraHalsduk, MAX_HALSDUK, sparaHalsduk } from "@/lib/halsduk/lager";
import { logga } from "@/lib/konto/repo";

export const maxDuration = 120;

const Body = z.union([z.object({ namn: z.string().trim().min(1).max(60), halsduk: HalsdukIn }), z.object({ kopiera: z.string().max(40) })]);

/** Bolagets sparade halsdukar (krav U1 2.4), den senast ändrade först. */
export async function GET(req: Request) {
  const vem = await halsdukFran(req);
  if (vem instanceof Response) return vem;
  return Response.json({ halsdukar: await halsdukar(vem.companyId) });
}

/** Sparar en halsduk ur halsduksagenten eller generatorn under bolaget, eller kopierar en sparad (`kopiera`). */
export async function POST(req: Request) {
  const vem = await halsdukFran(req, "design");
  if (vem instanceof Response) return vem;
  const body = await readJson(req, MAX_HALSDUK);
  if (body === undefined) return Response.json({ error: "Halsduken är för stor. Välj ett mindre foto." }, { status: 413 });
  const p = Body.safeParse(body);
  if (!p.success) return Response.json({ error: "Halsduken går inte att läsa." }, { status: 400 });
  try {
    const r = "kopiera" in p.data ? await kopieraHalsduk(p.data.kopiera, vem.companyId, vem.userId) : await sparaHalsduk(vem.companyId, vem.userId, p.data.namn, p.data.halsduk);
    if (arFel(r)) return Response.json({ error: r.fel }, { status: r.status });
    await logga({ userId: vem.userId, companyId: vem.companyId, action: "halsduk_sparad", target: r.id, detail: { namn: r.namn, klubb: r.klubbNamn, ...("kopiera" in p.data ? { kopia: true } : {}) } });
    return Response.json({ halsduk: r }, { status: 201 });
  } catch (e) {
    console.error("craft/halsdukar", e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte spara halsduken." }, { status: 500 });
  }
}
