import { logga } from "@/lib/handelser/logg";
import { z } from "zod";
import { behorigFran } from "@/lib/konto/atkomst";
import { bolagetsMall } from "@/lib/newwave/wordmark/store";
import { ersattIShopparna, nyVersion, versionskedja } from "@/lib/poc/versioner";

export const maxDuration = 300;

const Body = z.object({
  /** Den nya versionens namn; saknas = samma namn. */
  name: z.string().trim().min(1).max(60).optional(),
  /** Ett annat wordmark; saknas = samma källa som förra versionen. */
  template: z.string().regex(/^[a-z0-9-]{2,40}$/).optional(),
  /** Ersätt den förra versionen i shopparna med en gång. */
  ersatt: z.boolean().optional(),
});

/** Designens versionskedja (krav 4.4), äldst först. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const { id } = await ctx.params;
  const kedja = await versionskedja(id, vem.companyId);
  return kedja.length ? Response.json({ versioner: kedja }) : Response.json({ error: "Designen finns inte." }, { status: 404 });
}

/**
 * En ny version av grunddesignen, och med `ersatt` nya klubbversioner i shopparna i stället för den förras. Kräver
 * behörigheten att publicera när shopparna ändras, annars att designa.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  const vem = await behorigFran(req, parsed.data.ersatt ? "publicera" : "design");
  if (!vem) return Response.json({ error: "Logga in med behörighet för det här." }, { status: 401 });
  const { id } = await ctx.params;
  if (parsed.data.template && !(await bolagetsMall(parsed.data.template, vem.companyId))) return Response.json({ error: "Wordmarket finns inte." }, { status: 400 });
  try {
    const ny = await nyVersion(id, vem.companyId, { name: parsed.data.name, source: parsed.data.template ? { type: "ordmall", template: parsed.data.template } : undefined });
    if (!ny) return Response.json({ error: "Designen finns inte." }, { status: 404 });
    const ersatt = parsed.data.ersatt ? await ersattIShopparna(id, ny.id, vem.companyId) : null;
    await logga({ handelse: "ny_version", vem: { id: vem.userId, namn: vem.namn }, companyId: vem.companyId, designId: ny.id, detalj: { fran: id, ...(ersatt ? { ersattIShopparna: true } : {}) } });
    return Response.json({ design: ny, ...(ersatt ? { ersatt: { ...ersatt, stoppade: ersatt.stoppade.slice(0, 200), stoppadeAntal: ersatt.stoppade.length } } : {}) });
  } catch (e) {
    console.error("craft/designs/version", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte göra en ny version." }, { status: 500 });
  }
}
