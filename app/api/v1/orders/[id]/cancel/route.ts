import { behorighetsSparr, behorigFran } from "@/lib/konto/atkomst";
import { readJson } from "@/lib/demoLimit";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { butikFran } from "@/lib/koppling/kanalAtkomst";
import { loginPath } from "@/lib/poc/auth";
import { cancelOrder, errorResponse, SHOP_KANAL } from "@/lib/poc/orders";

/**
 * Craft avbryter en order som inte börjat tillverkas: `{ reason? }`. 409 om ett jobb redan är i produktion eller skickat.
 * Butiken som la ordern kan också göra det, med sin nyckel (`x-api-key`): så rättar den ett namn på en halsduk.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const personal = await behorigFran(req, "order");
  const butik = personal ? null : await butikFran(req);
  if (!personal && !butik) {
    const utloggad = `Logga in som Craft (${loginPath("craft")}) eller ange butikens API-nyckel (x-api-key)`;
    return (await behorighetsSparr(req, "order", utloggad)) ?? Response.json({ error: utloggad }, { status: 401 });
  }
  const bolag = personal ? await bolagFran(req) : null;
  if (personal && !bolag) return utanBolag();
  const { id } = await ctx.params;
  const body = req.headers.get("content-length") === "0" ? {} : await readJson(req, 5_000);
  if (body === undefined) return Response.json({ error: "Kroppen är för stor" }, { status: 413 });
  const reason = body && typeof body === "object" && "reason" in body && typeof body.reason === "string" ? body.reason : undefined;
  try {
    return Response.json({ order: await cancelOrder(id, bolag, reason, butik ? { kanal: butik.kanal?.id ?? SHOP_KANAL } : {}) });
  } catch (e) {
    return errorResponse(e);
  }
}
