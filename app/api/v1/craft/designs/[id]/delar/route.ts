import { z } from "zod";
import { angraDelar, gallande, sparaDelar } from "@/lib/delar/lagring";
import { DelarSchema, rensaDelar, textForEnKlubb } from "@/lib/delar/regler";
import { delarnaPa, Plagget } from "@/lib/delar/utkast";
import { logga } from "@/lib/handelser/logg";
import { behorigFran, redigeringsSparr } from "@/lib/konto/atkomst";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { getDesign } from "@/lib/poc/store";

export const maxDuration = 120;

const KLUBB = z.string().regex(/^[a-z0-9-]{1,80}$/);
/** Så många av kollektionens klubbar prövas när ändringen gäller alla. */
const MAX_PROVADE = 24;
const Body = z.object({
  /** Bara den här klubben; saknas = alla klubbar med designen. */
  klubb: KLUBB.optional(),
  /** Ändringarna. Tomt = som i mallen. Null (bara med `klubb`) = klubben följer den för alla igen. */
  delar: z.union([DelarSchema, z.null()]),
  /** Plagget som ändringen gjordes på: den prövas där innan den sparas. */
  plagget: Plagget,
  /** De andra klubbarna i kollektionen, som ändringen också prövas för. */
  klubbar: z.array(KLUBB).max(48).optional(),
});

/** Sparar ändringarna av tryckets delar för designen. En ändring som inte går att tillverka på plagget sparas inte. */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await redigeringsSparr(req);
  if (sparr) return sparr;
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || (parsed.data.delar === null && !parsed.data.klubb)) return Response.json({ error: "Ogiltig ändring." }, { status: 400 });
  const { klubb, plagget, klubbar = [] } = parsed.data;
  if (!klubb && textForEnKlubb(parsed.data.delar).length) return Response.json({ error: "Klubbens namn och år ändras för en klubb i taget." }, { status: 400 });
  const { id } = await ctx.params;
  const design = await getDesign(id, vem.companyId);
  if (!design) return Response.json({ error: "Designen finns inte." }, { status: 404 });
  const tillatna = new Set(await tillatnaKlubbar(vem.companyId, [...new Set([plagget.klubb, ...(klubb ? [klubb] : []), ...klubbar])]));
  if (!tillatna.has(plagget.klubb) || (klubb && !tillatna.has(klubb))) return Response.json({ error: "Klubben hör inte till bolaget." }, { status: 403 });
  const delar = parsed.data.delar === null ? null : (rensaDelar(parsed.data.delar) ?? {});
  try {
    if (delar) {
      const lage = await delarnaPa(design, plagget, vem.companyId, rensaDelar(delar));
      if (!lage) return Response.json({ error: "Trycket går inte att ändra på den här produkten." }, { status: 400 });
      if (lage.problem.length) return Response.json({ error: lage.problem[0].fel }, { status: 422 });
    }
    await sparaDelar({ designId: id, clubId: klubb, delar, bolag: vem.companyId, vem: vem.userId });
    await logga({ handelse: "tryckdelar", vem: { id: vem.userId, namn: vem.namn }, companyId: vem.companyId, designId: id, clubId: klubb, detalj: { delar: delar === null ? "som för alla" : Object.keys(delar).length ? delar : "som i mallen" } });
    // Ett långt namn hos en annan klubb kan göra att samma ändring inte går där: klubbarna räknas upp, och ändras för sig.
    const problem: { klubb: string; fel: string }[] = [];
    if (delar && !klubb) {
      const egna = new Set((await gallande(id)).flatMap((r) => (r.clubId ? [r.clubId] : [])));
      const andra = [...new Set(klubbar)].filter((k) => k !== plagget.klubb && tillatna.has(k) && !egna.has(k)).slice(0, MAX_PROVADE);
      for (let i = 0; i < andra.length; i += 4)
        for (const l of await Promise.all(andra.slice(i, i + 4).map((k) => delarnaPa(design, { ...plagget, klubb: k, variant: undefined }, vem.companyId, rensaDelar(delar)).catch(() => null))))
          if (l?.problem.length) problem.push({ klubb: l.klubbnamn, fel: l.problem[0].fel });
    }
    return Response.json({ ok: true, problem });
  } catch (e) {
    console.error("craft/designs/delar", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte spara ändringen." }, { status: 500 });
  }
}

/** Ångrar den senaste sparningen: för alla klubbar, eller med `?klubb=` för en. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await redigeringsSparr(req);
  if (sparr) return sparr;
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const { id } = await ctx.params;
  const klubb = new URL(req.url).searchParams.get("klubb") ?? undefined;
  if (klubb && !KLUBB.safeParse(klubb).success) return Response.json({ error: "Ogiltig klubb." }, { status: 400 });
  if (!(await getDesign(id, vem.companyId))) return Response.json({ error: "Designen finns inte." }, { status: 404 });
  if (!(await angraDelar(id, klubb))) return Response.json({ error: "Det finns inget att ångra." }, { status: 409 });
  await logga({ handelse: "tryckdelar", vem: { id: vem.userId, namn: vem.namn }, companyId: vem.companyId, designId: id, clubId: klubb, detalj: { delar: "ångrad" } });
  return Response.json({ ok: true });
}
