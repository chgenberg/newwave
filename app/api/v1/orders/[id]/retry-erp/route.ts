import { behorighetsSparr } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { loginPath } from "@/lib/poc/auth";
import { errorResponse, retryErp } from "@/lib/poc/orders";

/**
 * Craft skickar en order som affärssystemet inte bekräftat till det igen, genom utkorgen mot New Waves hubb: posten
 * börjar om med nya försök i ett dygn och första försöket görs direkt. 502 om hubben fortfarande inte tar emot ordern
 * (den ligger då kvar i utkorgen och skickas igen av sig själv).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await behorighetsSparr(req, "order", `Logga in som Craft (${loginPath("craft")})`);
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  try {
    return Response.json({ order: await retryErp(id, bolag) });
  } catch (e) {
    return errorResponse(e);
  }
}
