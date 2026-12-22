import { z } from "zod";
import { vemFran } from "@/lib/handelser/vem";
import { behorigFran } from "@/lib/konto/atkomst";
import { feltext } from "@/lib/fel";
import { query } from "@/lib/poc/db";
import { radera, raderingsplan } from "@/lib/radering";

const Id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const Body = z.object({
  omfang: z.discriminatedUnion("typ", [z.object({ typ: z.literal("design"), designId: Id }), z.object({ typ: z.literal("klubb"), clubId: Id }), z.object({ typ: z.literal("material") }), z.object({ typ: z.literal("allt") })]),
  /** Torrkörning: säger vad som skulle tas bort, utan att något ändras. */
  torr: z.boolean(),
  /** Bolagets namn, skrivet av den som raderar allt. */
  bekraftelse: z.string().max(200).optional(),
});

/**
 * Radering av en design, en förenings material, bolagets material eller allt (leverantörssvaret 5.3.8). Kräver
 * administratör. När allt raderas ska bolagets namn stå i `bekraftelse`.
 */
export async function POST(req: Request) {
  const vem = await behorigFran(req, "anvandare");
  if (!vem) return Response.json({ error: "Det krävs en administratör för att radera." }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ogiltig begäran." }, { status: 400 });
  if (parsed.data.omfang.typ === "allt" && !parsed.data.torr) {
    const [b] = await query<{ name: string }>("SELECT name FROM companies WHERE id = $1", [vem.companyId]);
    if (!b || parsed.data.bekraftelse?.trim().toLocaleLowerCase("sv-SE") !== b.name.trim().toLocaleLowerCase("sv-SE")) return Response.json({ error: `Skriv ${b?.name ?? "bolagets namn"} för att bekräfta.` }, { status: 400 });
  }
  try {
    const plan = parsed.data.torr ? await raderingsplan(vem.companyId, parsed.data.omfang) : await radera(vem.companyId, parsed.data.omfang, await vemFran(req));
    if (parsed.data.omfang.typ === "allt" && !parsed.data.torr) await query("INSERT INTO audit_events (user_id, company_id, action, detail) VALUES ($1, $2, 'radering', $3)", [vem.roll ? vem.userId : null, vem.companyId, JSON.stringify(plan)]);
    return Response.json({ plan, torr: parsed.data.torr });
  } catch (e) {
    return Response.json({ error: e instanceof Error && e.message === "Designen finns inte." ? e.message : feltext(e, "craft/radera", "Det gick inte att radera.") }, { status: 400 });
  }
}
