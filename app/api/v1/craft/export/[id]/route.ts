import { behorigFran } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { type Export, exporten, fortsattExport, taBortExport } from "@/lib/koppling/export";
import { roleFromRequest } from "@/lib/poc/auth";

type Ctx = { params: Promise<{ id: string }> };

/** Exporten, när den hör till bolaget och den som frågar får se den. En export av allt är administratörens. */
async function med(req: Request, ctx: Ctx, arbete: (e: Export, bolag: string) => Promise<Response>): Promise<Response> {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const e = await exporten((await ctx.params).id, bolag);
  if (!e || (!e.designId && !(await behorigFran(req, "anvandare")))) return Response.json({ error: "Exporten finns inte." }, { status: 404 });
  return arbete(e, bolag);
}

/** Fortsätter en export som stannat. */
export const POST = (req: Request, ctx: Ctx) => med(req, ctx, async (e, bolag) => Response.json({ export: await fortsattExport(e.id, bolag) }));

/** Avbryter eller tar bort exporten och dess filer. */
export const DELETE = (req: Request, ctx: Ctx) => med(req, ctx, async (e, bolag) => Response.json({ ok: await taBortExport(e.id, bolag) }));
