import { oppnaForslag, forslagetsUnderlag } from "@/lib/forslag/forslag";
import { lasNyttSvar, sparaSvar } from "@/lib/forslag/svar";
import { logga } from "@/lib/handelser/logg";

const MAX = 100_000;

/** Kundens svar på förslaget (krav 14.3), med samma signerade länk som sidan. Inget sparas om vem som svarar. */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const f = await oppnaForslag((await ctx.params).token);
  if (!f) return Response.json({ error: "slut" }, { status: 404 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX) return Response.json({ error: "fel" }, { status: 413 });
  const text = await req.text().catch(() => "");
  let data: unknown = null;
  try {
    data = text.length <= MAX ? JSON.parse(text) : null;
  } catch {}
  const svar = lasNyttSvar(data);
  if (!svar) return Response.json({ error: "fel" }, { status: 400 });
  try {
    const varor = (await forslagetsUnderlag(f, { namn: "", epost: "" })).klubbar[0]?.varor ?? [];
    const r = await sparaSvar(f, svar, varor.map((v) => ({ id: v.id, titel: v.titel })));
    if ("fel" in r) return Response.json({ error: r.fel }, { status: 429 });
    await logga({ handelse: "forslag_svar", companyId: f.companyId, clubId: f.nyKund ? null : f.clubId, detalj: { id: f.id, svar: svar.svar, produkter: svar.varor.length } }).catch(() => undefined);
    return Response.json({ ok: true }, { status: 201 });
  } catch (e) {
    console.error("forslag/svar", e instanceof Error ? e.message : e);
    return Response.json({ error: "fel" }, { status: 500 });
  }
}
