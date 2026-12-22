import { z } from "zod";
import { angraAndring, avvisaKlubb, godkannKlubb } from "@/lib/register/klubbar";
import { farGodkanna, klubbUr } from "@/lib/register/svar";

const Body = z.object({
  val: z.enum(["godkann", "avvisa", "angra"]),
  /** När uppgifterna senast ändrades när granskaren såg dem: har någon ändrat dem sedan dess godkänns ingenting. */
  sedd: z.string().datetime().optional(),
  skal: z.string().trim().max(200).optional(),
});

/** Granskar klubben: godkänner uppgifterna och märket, avvisar klubben, eller tar bort ändringen som väntar. För Granskaren och administratören. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await farGodkanna(req);
  if (vem instanceof Response) return vem;
  const id = await klubbUr(vem, (await ctx.params).id);
  if (id instanceof Response) return id;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return Response.json({ error: "Okänt val." }, { status: 400 });
  try {
    const { val, sedd, skal } = b.data;
    const ok = val === "godkann" ? await godkannKlubb(id, vem.userId, sedd) : val === "avvisa" ? await avvisaKlubb(id, vem.userId, skal) : await angraAndring(id, vem.userId);
    if (ok) return Response.json({ ok: true });
    return Response.json({ error: val === "godkann" ? "Uppgifterna har ändrats sedan du öppnade dem. Titta en gång till." : "Klubben har inget att granska." }, { status: 409 });
  } catch (e) {
    console.error("register/granska", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Det gick inte att spara. Försök igen." }, { status: 500 });
  }
}
