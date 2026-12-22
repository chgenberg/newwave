import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { loginPath, roleFromRequest } from "@/lib/poc/auth";
import { byggFilernaIgen, errorResponse } from "@/lib/poc/orders";

export const maxDuration = 300;

/** Bygger orderns produktionsfiler på nytt när någon av dem inte gick att bygga. Svar: `{ trasiga }`, tomt när allt gick. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: `Logga in som Craft (${loginPath("craft")})` }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  try {
    return Response.json({ trasiga: await byggFilernaIgen((await ctx.params).id, bolag) });
  } catch (e) {
    return errorResponse(e);
  }
}
