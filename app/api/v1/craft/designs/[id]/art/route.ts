import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { farSeKlubb } from "@/lib/koppling/bildatkomst";
import { roleFromRequest } from "@/lib/poc/auth";
import { clubArtwork, designArt, designById, pocClub } from "@/lib/poc/build";
import { designensBolag } from "@/lib/poc/store";

/**
 * Designens uppladdade konstverk, eller med `?c=` klubbens version av det: i klubbens färger och med klubbens märke.
 * Originalfilen är bolagets egen, så den lämnas bara ut till den som arbetar i designens bolag.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return new Response("Logga in som Craft.", { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  if ((await designensBolag(id).catch(() => null)) !== bolag) return new Response("Hittades inte", { status: 404 });
  const clubId = new URL(req.url).searchParams.get("c");
  const design = await designById(id).catch(() => null);
  const art = design ? await designArt(design) : null;
  if (!art) return new Response("Hittades inte", { status: 404 });
  const club = clubId ? await pocClub(clubId) : null;
  if (clubId && (!club || !(await farSeKlubb(req, club.id)))) return new Response("Hittades inte", { status: 404 });
  const png = club ? await clubArtwork(art, club, "#F4F3EF", 800) : art;
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" } });
}
