import { redigeringsSparr } from "@/lib/konto/atkomst";
import { vemFran } from "@/lib/handelser/vem";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { ContentError, rewriteDraft, utanKostnad } from "@/lib/poc/content";

export const maxDuration = 120;

/**
 * "Skriv om med AI": utkastets texter till Instagram, Facebook och nyhetsbrevet skrivs om av textmodellen. Bara på
 * knapptryck; kostnaden loggas internt men visas inte (den ingår i det fasta priset). Mejlet till klubben rörs inte. Kräver Crafts inloggning.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await redigeringsSparr(req);
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  try {
    const { draft } = await rewriteDraft(id, bolag, await vemFran(req));
    return Response.json({ draft: utanKostnad(draft) });
  } catch (e) {
    if (e instanceof ContentError) return Response.json({ error: e.message }, { status: e.status });
    console.error("craft/innehall/ai", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte skriva om texterna." }, { status: 500 });
  }
}
