import { behorighetsSparr } from "@/lib/konto/atkomst";
import { readJson } from "@/lib/demoLimit";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { loginPath } from "@/lib/poc/auth";
import { cancelOrder, errorResponse } from "@/lib/poc/orders";

/** Craft avbryter en order som inte börjat tillverkas: `{ reason? }`. 409 om ett jobb redan är i produktion eller skickat. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await behorighetsSparr(req, "order", `Logga in som Craft (${loginPath("craft")})`);
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const body = req.headers.get("content-length") === "0" ? {} : await readJson(req, 5_000);
  if (body === undefined) return Response.json({ error: "Kroppen är för stor" }, { status: 413 });
  const reason = body && typeof body === "object" && "reason" in body && typeof body.reason === "string" ? body.reason : undefined;
  try {
    return Response.json({ order: await cancelOrder(id, bolag, reason) });
  } catch (e) {
    return errorResponse(e);
  }
}
