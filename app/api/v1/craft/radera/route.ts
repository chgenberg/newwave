import { z } from "zod";
import { vemFran } from "@/lib/handelser/vem";
import { behorigFran } from "@/lib/konto/atkomst";
import { radera, raderingsplan } from "@/lib/radering";

const Id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const Body = z.object({
  omfang: z.discriminatedUnion("typ", [z.object({ typ: z.literal("design"), designId: Id }), z.object({ typ: z.literal("klubb"), clubId: Id }), z.object({ typ: z.literal("allt") })]),
  /** Torrkörning: säger vad som skulle tas bort, utan att något ändras. */
  torr: z.boolean(),
});

/** Radering av en design, en förenings material eller allt material (leverantörssvaret 5.3.8). Kräver administratör. */
export async function POST(req: Request) {
  const vem = await behorigFran(req, "anvandare");
  if (!vem) return Response.json({ error: "Det krävs en administratör för att radera." }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ogiltig begäran." }, { status: 400 });
  try {
    const plan = parsed.data.torr ? await raderingsplan(vem.companyId, parsed.data.omfang) : await radera(vem.companyId, parsed.data.omfang, await vemFran(req));
    return Response.json({ plan, torr: parsed.data.torr });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Det gick inte att radera." }, { status: 400 });
  }
}
