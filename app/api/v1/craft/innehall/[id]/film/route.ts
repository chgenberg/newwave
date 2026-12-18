import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";
import { fetchCtx, getDraft } from "@/lib/poc/content";
import { filmLage, filmNamn, filmOmslag, hasFfmpeg, klubbFilm } from "@/lib/poc/film";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Filmen till klubbens Stories och TikTok (lib/poc/film.ts), som mp4. Finns den inte klipps den nu – det tar 10–40
 * sekunder – och sparas. Kräver Crafts inloggning.
 *
 * - `?finns=1`: `{ finns, ffmpeg }` utan att göra något.
 * - `?omslag=1`: filmens omslagsbild (JPG), 404 om filmen inte är gjord.
 * - `?ladda=1`: filmen som nedladdning, med filnamn.
 *
 * Svarar på `Range`, så att Safari och mobilernas spelare kan spola i filmen.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const draft = /^[A-Za-z0-9-]{1,60}$/.test(id) ? await getDraft(id, bolag).catch(() => null) : null;
  if (!draft) return Response.json({ error: "Utkastet finns inte." }, { status: 404 });
  const q = new URL(req.url).searchParams;
  try {
    if (q.has("finns")) return Response.json({ finns: (await filmLage(draft)).finns, ffmpeg: await hasFfmpeg() }, { headers: { "Cache-Control": "private, no-store" } });
    if (q.has("omslag")) {
      const jpg = await filmOmslag(draft);
      return jpg ? new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } }) : new Response(null, { status: 404 });
    }
    const film = await klubbFilm(draft, fetchCtx(req));
    if (!film) return Response.json({ error: (await hasFfmpeg()) ? "Det finns inga bilder att göra filmen av än." : "Filmen går inte att göra här: ffmpeg saknas på servern." }, { status: 503 });
    const total = film.length;
    const headers: Record<string, string> = {
      "Content-Type": "video/mp4",
      "Accept-Ranges": "bytes",
      // Adressen bär en version av underlaget (`v`), så filmen kan ligga kvar i webbläsaren.
      "Cache-Control": q.has("v") ? "private, max-age=86400" : "private, no-cache",
      ...(q.has("ladda") ? { "Content-Disposition": `attachment; filename="${filmNamn(draft)}"` } : {}),
    };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
    if (range && (range[1] || range[2])) {
      // "bytes=a-b", "bytes=a-" eller "bytes=-n" (de sista n).
      const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
      if (!(start <= end) || start >= total) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
      return new Response(new Uint8Array(film.subarray(start, end + 1)), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(end - start + 1) } });
    }
    return new Response(new Uint8Array(film), { headers: { ...headers, "Content-Length": String(total) } });
  } catch (e) {
    console.error("craft/innehall/film", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Filmen gick inte att göra." }, { status: 500 });
  }
}
