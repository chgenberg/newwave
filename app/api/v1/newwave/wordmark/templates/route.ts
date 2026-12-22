import { godkannAiLogg } from "@/lib/ai/logg";
import { feltext } from "@/lib/fel";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { bolagFran } from "@/lib/konto/bolag";
import { redigeringsSparr } from "@/lib/konto/atkomst";
import { farSeKlubb } from "@/lib/koppling/bildatkomst";
import { z } from "zod";
import { lacksText, textsFor } from "@/lib/newwave/wordmark/render";
import { fitScore } from "@/lib/newwave/wordmark/schema";
import { templateStats } from "@/lib/newwave/wordmark/stats";
import { allTemplates, bolagetsMall, removeTemplate, saveTemplate, wordmarkClub } from "@/lib/newwave/wordmark/store";
import { NU, ritklubb } from "@/lib/register/ritklubb";
import { RATT_SAKNAS, rattUr } from "@/lib/ratt";

/**
 * Wordmarken som går att välja. Med en klubb kommer de som passar namnlängden bäst först och mallar som kräver text
 * klubben saknar (jubileum utan grundandeår) tas bort; `sort=popular` sorterar efter klubbarnas val. Ryggtrycken
 * hamnar sist eftersom de inte är ett wordmark för bröstet.
 */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const id = params.get("id");
  if (id) {
    const template = await bolagetsMall(id, await bolagFran(req));
    return template ? Response.json({ template }) : Response.json({ error: "Mallen finns inte." }, { status: 404 });
  }
  const c = params.get("c") ?? "";
  // Ett annat bolags egen klubb finns inte för den som frågar.
  const [club, stats] = await Promise.all([(await farSeKlubb(req, c)) ? ritklubb(c, NU) : null, templateStats()]);
  const texts = club ? textsFor(club, {}) : null;
  const names = texts ? { name1: texts.name1, name2: texts.name2 } : null;
  const chars = names ? [...names.name2].length : 8;
  const templates = (await allTemplates())
    .filter((t) => !t.hidden && !(texts && lacksText(t, texts)))
    .map((t) => ({ id: t.id, name: t.name, style: t.style, source: t.source, score: fitScore(t, chars), stats: stats[t.id] }));
  const popular = (a: (typeof templates)[number], b: (typeof templates)[number]) => (b.stats?.score ?? 0) - (a.stats?.score ?? 0);
  const back = (t: (typeof templates)[number]) => (t.style === "Rygg" ? 1 : 0);
  if (params.get("sort") === "popular") templates.sort((a, b) => back(a) - back(b) || popular(a, b));
  else if (club) templates.sort((a, b) => back(a) - back(b) || b.score - a.score || popular(a, b));
  return Response.json({ templates, names });
}

/** `kopia`: det sparade wordmarket som ändrats i studion. Rätten till det bekräftades när det laddades upp, och gäller bara dess egen grafik. */
const Body = z.object({ template: z.unknown(), source: z.enum(["import", "agent"]), kopia: z.string().regex(/^[a-z0-9-]{2,40}$/).optional() });
const ur = (template: unknown) => (template as { made?: { rights?: { at?: unknown } } } | null)?.made?.rights?.at;

/** Grafiken i ett wordmark, oavsett vilken av klubbens färger delarna har: det är det enda studion ändrar i den. */
const grafik = (template: unknown): string[] => {
  const lager = (template as { layers?: unknown } | null)?.layers;
  return Array.isArray(lager) ? (lager as { kind?: unknown; svg?: unknown }[]).flatMap((l) => (l?.kind === "art" && typeof l.svg === "string" ? [l.svg.replace(/\{\w+\}/g, "{}")] : [])) : [];
};

/** Är allt i wordmarket hämtat ur det sparade som det sägs vara en kopia av? */
async function arKopia(template: unknown, kopia: string | undefined, bolag: string | null): Promise<boolean> {
  const original = kopia ? await bolagetsMall(kopia, bolag) : null;
  if (!original) return false;
  const finns = new Set(grafik(original));
  return grafik(template).every((g) => finns.has(g));
}

export async function POST(req: Request) {
  const sparr = await redigeringsSparr(req);
  if (sparr) return sparr;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Mallen saknas." }, { status: 400 });
  // En uppladdad design sparas bara när rätten att använda den är bekräftad (leverantörssvaret 5.4.3).
  if (parsed.data.source === "import" && !rattUr(ur(parsed.data.template)) && !(await arKopia(parsed.data.template, parsed.data.kopia, await bolagFran(req)))) return Response.json({ error: RATT_SAKNAS }, { status: 400 });
  try {
    const template = await saveTemplate(parsed.data.template, parsed.data.source);
    const [vem, bolag] = [await vemFran(req), (await bolagFran(req)) ?? "craft"];
    const { ai } = template.made ?? {};
    // Personen har sett och sparat det AI läst eller föreslagit.
    if (ai) await godkannAiLogg({ bolag, vem, funktioner: ["lasning", "wordmark"], ref: ai.at });
    await logga({ handelse: "wordmark_sparat", vem, companyId: bolag, ai: ai ? { funktion: ai.task === "read" ? "Designläsning" : "Wordmark", modell: ai.model } : null, detalj: { wordmark: template.id, namn: template.name } });
    return Response.json({ template });
  } catch (e) {
    return Response.json({ error: e instanceof z.ZodError ? "Mallen följer inte formatet." : feltext(e, "wordmark/templates", "Kunde inte spara mallen.") }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const sparr = await redigeringsSparr(req);
  if (sparr) return sparr;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const utfall = await removeTemplate(id);
  if (utfall === "borttagen") return new Response(null, { status: 204 });
  return utfall === "används" ? Response.json({ error: "Wordmarket används av klubbar eller kollektioner och kan inte tas bort." }, { status: 409 }) : Response.json({ error: "Bara egna wordmarks kan tas bort." }, { status: 404 });
}
