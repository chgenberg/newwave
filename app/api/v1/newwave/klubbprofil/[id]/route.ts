import { z } from "zod";
import { readJson } from "@/lib/demoLimit";
import { klubbSparr } from "@/lib/konto/aldreApi";
import { farSeKlubb } from "@/lib/koppling/bildatkomst";
import { clubDetail } from "@/lib/newwave/clubRegistry";
import { BILDSTIL_MAX, COLORS_MAX, colorFrom, PROMPT_MAX, readClubProfile, writeClubProfile } from "@/lib/newwave/clubProfile";
import { analyseradBildstil } from "@/lib/newwave/clubStyle";
import { platsNamn } from "@/lib/scarfScene";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Klubbens profil i klubbregistret (`lib/newwave/clubProfile.ts`): egna färger och en egen instruktion till
 * halsduksagenten och klubbagenten. Ett nytt anrop vid sidan av registrets; registrets eget svar är oförändrat.
 * Färgerna kommer både som hex och som RGB. Bara den som har sajtens lösenord når det; klubbarnas länkar gör det inte.
 * GET ger också bildstilen ur klubbens webbplats (`analys`, lib/newwave/clubStyle.ts) och var klubbflödet fotograferar
 * klubben (`plats`, efter sporten).
 */
async function svar(id: string, sport: string) {
  const [profil, analys] = await Promise.all([readClubProfile(id), analyseradBildstil(id)]);
  return { ...profil, analys, plats: platsNamn(sport || analys?.sport) };
}

export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const d = (await farSeKlubb(req, id)) ? await clubDetail(id) : null;
  if (!d) return Response.json({ error: "Klubben finns inte i registret." }, { status: 404 });
  return Response.json(await svar(id, d.sport), { headers: { "Cache-Control": "no-store" } });
}

const Body = z.object({
  /** Hex, `rgb(…)` eller tre tal; null går tillbaka till de skrapade färgerna. */
  colors: z.array(z.string().trim().min(1).max(40)).min(1).max(COLORS_MAX).nullable().optional(),
  /** Klubbens egen instruktion; null eller tom går tillbaka till standardtonen. */
  prompt: z.string().max(PROMPT_MAX + 200).nullable().optional(),
  /** Klubbens egen bildstil för klubbflödets foton; null eller tom går tillbaka till den analyserade. */
  bildstil: z.string().max(BILDSTIL_MAX + 200).nullable().optional(),
});

export async function PUT(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const nej = await klubbSparr(req, id);
  if (nej) return nej;
  const d = await clubDetail(id);
  if (!d) return Response.json({ error: "Klubben finns inte i registret." }, { status: 404 });
  const body = await readJson(req, 20_000);
  if (body === undefined) return Response.json({ error: "För mycket text." }, { status: 413 });
  const parsed = Body.safeParse(body);
  if (!parsed.success) return Response.json({ error: `Högst ${COLORS_MAX} färger och ${PROMPT_MAX} tecken.` }, { status: 400 });
  const bad = parsed.data.colors?.find((c) => !colorFrom(c));
  if (bad) return Response.json({ error: `"${bad}" är ingen färg. Skriv till exempel #1A2B3C eller rgb(26, 43, 60).` }, { status: 400 });
  await writeClubProfile(id, parsed.data);
  return Response.json(await svar(id, d.sport), { headers: { "Cache-Control": "no-store" } });
}
