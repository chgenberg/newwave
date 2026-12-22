import { redigeringsSparr } from "@/lib/konto/atkomst";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { z } from "zod";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";
import { query } from "@/lib/poc/db";
import { designfilUr, MAX_DESIGNFIL } from "@/lib/poc/designfil";
import { getDesign, insertDesign, listDesigns, setClubProducts } from "@/lib/poc/store";
import type { Design } from "@/lib/poc/types";
import { rattUr } from "@/lib/ratt";
import { bolagetsMall, publishTemplates, TemplateTaken } from "@/lib/newwave/wordmark/store";

export const maxDuration = 60;

const NAME = z.string().trim().min(1).max(60);
const Wordmark = z.object({ name: NAME, template: z.string().regex(/^[a-z0-9-]{2,40}$/), demo: z.boolean().optional() });

/** Designen som listan visar den: konstverket som en adress i stället för hela bilden. */
const view = (d: Design) => ({
  id: d.id,
  name: d.name,
  type: d.source.type,
  template: d.source.type === "ordmall" ? d.source.template : undefined,
  art: d.source.type === "fil" ? `/api/v1/craft/designs/${d.id}/art` : undefined,
  createdAt: d.createdAt,
});

export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  try {
    return Response.json({ designs: (await listDesigns(bolag)).map(view) });
  } catch (e) {
    console.error("craft/designs", e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte läsa designerna." }, { status: 500 });
  }
}

/**
 * Skapar Crafts design. Ett wordmark: JSON `{ name, template }`. En uppladdad fil: formulär med `name` och `file`
 * (PNG, JPG, WEBP eller SVG) och `ratt`, tidpunkten då rätten att använda filen bekräftades – utan den nekas filen.
 * `fran` i stället för `ratt`: en design i bolaget vars fil används igen (förra säsongens). Då är det den sparade filen som
 * gäller, inte den som skickas: rätten är bekräftad för just den. Filen sparas som PNG med genomskinlig bakgrund, i
 * databasen tillsammans med designen.
 * Kräver Crafts inloggning.
 */
export async function POST(req: Request) {
  const sparr = await redigeringsSparr(req, "Logga in som Craft för att spara designer.");
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      if (Number(req.headers.get("content-length") ?? 0) > MAX_DESIGNFIL + 100_000) return Response.json({ error: "Filen är för stor – max 10 MB." }, { status: 413 });
      const form = await req.formData().catch(() => null);
      const name = NAME.safeParse(form?.get("name"));
      if (!(form?.get("file") instanceof File) || !name.success) return Response.json({ error: "Välj en fil och ge designen ett namn." }, { status: 400 });
      // Rätten att använda filen (leverantörssvaret 5.4.3) prövas innan filen läses, och sparas med designen.
      const fran = String(form.get("fran") ?? "").slice(0, 40);
      const forra = fran && !rattUr(form.get("ratt")) ? (await getDesign(fran, bolag))?.source : undefined;
      const fil = forra?.type === "fil" ? { source: forra } : await designfilUr(form);
      if ("fel" in fil) return Response.json({ error: fil.fel }, { status: fil.status });
      const { artUrl, rights: ratt } = fil.source;
      const design = await insertDesign({ name: name.data, source: { type: "fil", artUrl, ...(ratt ? { rights: ratt } : {}) }, companyId: bolag });
      await logga({ handelse: "skapad", vem: await vemFran(req), companyId: bolag, designId: design.id, detalj: { namn: design.name, typ: "fil", ...(ratt ? { rattBekraftad: ratt } : {}) } });
      return Response.json({ design: view(design) });
    }
    const parsed = Wordmark.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Välj ett wordmark och ge designen ett namn." }, { status: 400 });
    const template = await bolagetsMall(parsed.data.template, bolag);
    if (!template) return Response.json({ error: "Wordmarket finns inte." }, { status: 404 });
    // En mall som Craft själv importerat delas, så att klubbarnas shoppar och tryckeriet kan rita den.
    if (template.source !== "inbyggd") await publishTemplates([template.id]);
    const design = await insertDesign({ name: parsed.data.name, source: { type: "ordmall", template: template.id, ...(parsed.data.demo ? { demo: true } : {}) }, companyId: bolag });
    await logga({ handelse: "skapad", vem: await vemFran(req), companyId: bolag, designId: design.id, detalj: { namn: design.name, typ: "wordmark", wordmark: template.id, ...(parsed.data.demo ? { demo: true } : {}) } });
    if (parsed.data.demo) {
      // En demokollektion i taget: de tidigare tas ur klubbarnas shoppar, så att samma produkter inte står där flera
      // gånger efter några genomgångar. Fotografierna ligger kvar och återanvänds (lib/poc/content.ts).
      try {
        const gamla = await query("SELECT id FROM designs WHERE source->>'demo' = 'true' AND id <> $1 AND company_id = $2", [design.id, bolag]);
        for (const g of gamla) await setClubProducts({ designId: String(g.id), from: ["publicerad"], bolag }, { status: "borttagen" });
      } catch (e) {
        console.error("craft/designs: äldre demokollektioner gick inte att ta ur shopparna –", e instanceof Error ? e.message : e);
      }
    }
    return Response.json({ design: view(design) });
  } catch (e) {
    if (e instanceof TemplateTaken) return Response.json({ error: e.message }, { status: 409 });
    console.error("craft/designs", e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte spara designen." }, { status: 500 });
  }
}
