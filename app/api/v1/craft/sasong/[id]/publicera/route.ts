import { publiceringsSparr } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { ContentError, shopOrigin } from "@/lib/poc/content";
import { runPlan } from "@/lib/poc/seasons";

export const maxDuration = 300;

/** "Publicera nu": planen publiceras direkt, utan att vänta på dagen. Kräver Crafts inloggning. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await publiceringsSparr(req, "shoppar");
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  try {
    const plan = await runPlan(id, shopOrigin(req), bolag);
    return Response.json({ plan }, { status: plan.status === "fel" ? 500 : 200 });
  } catch (e) {
    if (e instanceof ContentError) return Response.json({ error: e.message }, { status: e.status });
    console.error("craft/sasong/publicera", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte publicera planen." }, { status: 500 });
  }
}
