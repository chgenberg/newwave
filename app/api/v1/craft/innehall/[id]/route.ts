import { behorigFran, redigeringsSparr } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { z } from "zod";
import { roleFromRequest } from "@/lib/poc/auth";
import { ContentError, draftUrls, getDraft, setDraftStatus, utanKostnad } from "@/lib/poc/content";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { aterstallTexter, sparaTexter } from "@/lib/poc/texter";

/** Ett utkast med bildernas och paketets adresser. Kräver Crafts inloggning. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const draft = await getDraft(id, bolag).catch(() => null);
  if (!draft) return Response.json({ error: "Utkastet finns inte." }, { status: 404 });
  return Response.json({ draft: utanKostnad(draft), files: draftUrls(id) });
}

const Txt = z.string().max(20_000);
const Body = z.union([
  z.object({ status: z.enum(["utkast", "skickat"]) }),
  z.object({ aterstall: z.enum(["texter", "mejl"]) }),
  z.object({ texts: z.object({ instagram: Txt, facebook: Txt, newsletter: z.object({ subject: Txt, body: Txt }) }).optional(), mail: z.object({ subject: Txt, body: Txt }).optional() }).refine((b) => b.texts || b.mail),
]);

/**
 * Ändrar ett utkast: "Markera som skickat" när Craft skickat mejlet själv, eller tillbaka till utkast (`status`);
 * texterna och mejlet ändrade för hand (`texts`, `mail`); eller plattformens egna texter tillbaka (`aterstall`).
 * Inget mejl skickas härifrån.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await redigeringsSparr(req);
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ange status, texterna eller mejlet." }, { status: 400 });
  const b = parsed.data;
  if (!("status" in b) && !(await behorigFran(req, "design"))) return Response.json({ error: "Din roll får inte ändra texterna." }, { status: 403 });
  try {
    const vem = await vemFran(req);
    const draft = "status" in b ? await setDraftStatus(id, b.status, bolag) : "aterstall" in b ? await aterstallTexter(id, bolag, b.aterstall) : await sparaTexter(id, bolag, b, vem.namn);
    if (!draft) return Response.json({ error: "Utkastet finns inte." }, { status: 404 });
    if ("status" in b) await logga({ handelse: b.status === "skickat" ? "markt_skickat" : "markt_utkast", vem, companyId: bolag, designId: draft.designId, clubId: draft.clubId, detalj: { utkast: id } });
    else await logga({ handelse: "texter_andrade", vem, companyId: bolag, designId: draft.designId, clubId: draft.clubId, detalj: { utkast: id, ...("aterstall" in b ? { aterstallt: b.aterstall } : { texter: Boolean(b.texts), mejl: Boolean(b.mail) }) } });
    return Response.json({ draft: utanKostnad(draft) });
  } catch (e) {
    if (e instanceof ContentError) return Response.json({ error: e.message }, { status: e.status });
    console.error("craft/innehall/status", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte spara." }, { status: 500 });
  }
}
