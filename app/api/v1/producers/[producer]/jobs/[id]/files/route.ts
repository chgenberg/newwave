import { jobbzip } from "@/lib/poc/jobbzip";
import { ensureJobFiles, errorResponse, producerAccess } from "@/lib/poc/orders";

export const maxDuration = 300;

/** Jobbets alla produktionsfiler i en zip. Producentens inloggning eller nyckel, som för en fil i taget. */
export async function GET(req: Request, ctx: { params: Promise<{ producer: string; id: string }> }) {
  const { producer: p, id } = await ctx.params;
  const producer = await producerAccess(req, p, { query: true });
  if (producer instanceof Response) return producer;
  try {
    const job = await ensureJobFiles(id);
    if (!job || job.producer !== producer) return Response.json({ error: "Jobbet finns inte" }, { status: 404 });
    return await jobbzip(job);
  } catch (e) {
    return errorResponse(e);
  }
}
