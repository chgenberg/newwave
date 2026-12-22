import { logga } from "@/lib/handelser/logg";
import { z } from "zod";
import { behorigFran, publiceringsSparr } from "@/lib/konto/atkomst";
import { bolagetsMall, publishTemplates, TemplateTaken } from "@/lib/newwave/wordmark/store";
import { shopOrigin } from "@/lib/poc/content";
import { designfilUr, MAX_DESIGNFIL } from "@/lib/poc/designfil";
import { getDesign } from "@/lib/poc/store";
import type { Design } from "@/lib/poc/types";
import { ersattIShopparna, nyVersion, versionensKlubbar, versionskedja } from "@/lib/poc/versioner";

export const maxDuration = 300;

const Body = z.object({
  /** Den nya versionens namn; saknas = samma namn. */
  name: z.string().trim().min(1).max(60).optional(),
  /** Ett annat wordmark; saknas = samma källa som förra versionen. */
  template: z.string().regex(/^[a-z0-9-]{2,40}$/).optional(),
  /** En version som redan finns i kedjan, i stället för en ny. */
  till: z.string().max(40).optional(),
  /** Ersätt versionen i shopparna med en gång. */
  ersatt: z.boolean().optional(),
  /** Klubbarna som får den nya versionen; saknas = alla som har den förra. */
  klubbar: z.array(z.string().regex(/^[a-z0-9-]{1,80}$/)).min(1).max(6000).optional(),
  /** Den förra versionen i de klubbarnas shoppar: tas bort (standard) eller ligger kvar bredvid. */
  gamla: z.enum(["bort", "kvar"]).optional(),
});

/** Designens versionskedja (krav 4.4), äldst först, och klubbarna som har designen i sin shop. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const { id } = await ctx.params;
  const [kedja, klubbar] = await Promise.all([versionskedja(id, vem.companyId), versionensKlubbar(id, vem.companyId)]);
  return kedja.length ? Response.json({ versioner: kedja, klubbar }) : Response.json({ error: "Designen finns inte." }, { status: 404 });
}

/**
 * En ny version av grunddesignen – ett annat wordmark eller namn (JSON), eller en ny fil (formulär med `file`, `ratt`
 * och resten som JSON i `val`) – och med `ersatt` nya klubbversioner i shopparna, för alla klubbar eller de i `klubbar`.
 * Med `till` används en version som redan finns. Kräver behörigheten att publicera när shopparna ändras, annars att designa.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const formular = (req.headers.get("content-type") ?? "").includes("multipart/form-data");
  // Inget läses in för den som inte får göra en ny version.
  if (!(await behorigFran(req, ["design", "publicera"]))) return Response.json({ error: "Logga in med behörighet för det här." }, { status: 401 });
  if (formular && Number(req.headers.get("content-length") ?? 0) > MAX_DESIGNFIL + 500_000) return Response.json({ error: "Filen är för stor – max 10 MB." }, { status: 413 });
  const form = formular ? await req.formData().catch(() => null) : null;
  const val = formular ? await Promise.resolve(String(form?.get("val") ?? "{}")).then(JSON.parse).catch(() => null) : await req.json().catch(() => null);
  const parsed = Body.safeParse(val);
  if (!parsed.success) return Response.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  const { name, template, till, ersatt, klubbar, gamla } = parsed.data;
  if (ersatt) {
    const sparr = await publiceringsSparr(req, "shoppar");
    if (sparr) return sparr;
  }
  const vem = await behorigFran(req, ersatt ? "publicera" : "design");
  if (!vem) return Response.json({ error: "Logga in med behörighet för det här." }, { status: 401 });
  if (till && !ersatt) return Response.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  const { id } = await ctx.params;
  try {
    const fran = await getDesign(id, vem.companyId);
    if (!fran) return Response.json({ error: "Designen finns inte." }, { status: 404 });
    // En sparad halsduk har sina egna maskor: en ny version av den görs på sidan Halsdukar (lib/halsduk/lager.ts).
    if (fran.source.type === "fil" && fran.source.halsduk && (formular || template)) return Response.json({ error: "Designen är en sparad halsduk. Ändra den på sidan Halsdukar." }, { status: 400 });
    // En ny version har samma slags källa som den förra: klubbarnas texter hör till ett wordmark, inte till en fil.
    if (template && fran.source.type !== "ordmall") return Response.json({ error: "Designen är en egen fil. Ladda upp en ny fil." }, { status: 400 });
    const mall = template ? await bolagetsMall(template, vem.companyId) : null;
    if (template && !mall) return Response.json({ error: "Wordmarket finns inte." }, { status: 400 });
    // Ett eget wordmark delas, så att klubbarnas shoppar och tryckeriet kan rita det.
    if (mall && mall.source !== "inbyggd") await publishTemplates([mall.id]);
    let source: Design["source"] | undefined = template ? { type: "ordmall", template } : undefined;
    if (formular) {
      if (fran.source.type !== "fil") return Response.json({ error: "Designen är ett wordmark. Välj ett annat wordmark." }, { status: 400 });
      const fil = await designfilUr(form);
      if ("fel" in fil) return Response.json({ error: fil.fel }, { status: fil.status });
      source = fil.source;
    }
    let ny: Design | null;
    if (till) {
      // Bara en version i samma kedja går att byta till.
      if (till === id || !(await versionskedja(id, vem.companyId)).some((v) => v.id === till)) return Response.json({ error: "Versionen finns inte." }, { status: 404 });
      ny = await getDesign(till, vem.companyId);
    } else ny = await nyVersion(id, vem.companyId, { name, source });
    if (!ny) return Response.json({ error: "Designen finns inte." }, { status: 404 });
    const r = ersatt ? await ersattIShopparna(id, ny.id, vem.companyId, { klubbar, behallGamla: gamla === "kvar", vem: vem.userId, origin: shopOrigin(req) }) : null;
    await logga({ handelse: "ny_version", vem: { id: vem.userId, namn: vem.namn }, companyId: vem.companyId, designId: ny.id, detalj: { fran: id, ...(source?.type === "fil" ? { fil: true, rattBekraftad: source.rights } : {}), ...(r ? { ersattIShopparna: true, klubbar: r.klubbar, produkter: r.publicerade, gamla: gamla ?? "bort", ...(klubbar ? { valda: klubbar.length } : {}) } : {}) } });
    // Filen själv skickas inte tillbaka: listan visar den som en adress.
    const design = { id: ny.id, name: ny.name, createdAt: ny.createdAt, source: ny.source.type === "fil" ? { type: "fil" as const } : ny.source, ...(ny.source.type === "fil" ? { art: `/api/v1/craft/designs/${ny.id}/art` } : {}) };
    return Response.json({ design, ...(r ? { ersatt: { ...r, stoppade: r.stoppade.slice(0, 200), stoppadeAntal: r.stoppade.length } } : {}) });
  } catch (e) {
    if (e instanceof TemplateTaken) return Response.json({ error: e.message }, { status: 409 });
    console.error("craft/designs/version", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte göra en ny version." }, { status: 500 });
  }
}
