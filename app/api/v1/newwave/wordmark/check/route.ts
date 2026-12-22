import { z } from "zod";
import { farSeKlubb } from "@/lib/koppling/bildatkomst";
import { queryClubs } from "@/lib/newwave/clubRegistry";
import { sanitizeArt } from "@/lib/newwave/wordmark/art";
import { type ClubCheck, renderWordmark } from "@/lib/newwave/wordmark/render";
import { TemplateSchema } from "@/lib/newwave/wordmark/schema";
import { findTemplate } from "@/lib/newwave/wordmark/store";
import { NU, ritklubb } from "@/lib/register/ritklubb";

const Body = z.object({
  /** En sparad malls id, eller en mall som ännu inte är sparad – det som just nu ritas i designstudion. */
  template: z.union([z.string().min(1).max(60), TemplateSchema]),
  clubs: z.array(z.string().max(40)).max(60).optional(),
  /** Så många av de största klubbarna med märke, för att se hur designen klarar sig innan den går till alla. */
  sample: z.number().int().min(1).max(200).optional(),
  variant: z.enum(["light", "dark"]).default("light"),
});
const AT_ONCE = 8;

/**
 * Ritar designen för klubbarna och returnerar det kontrollen såg: namn som kortats eller blir för små, färger som inte
 * syns och märken som saknas. Ingen AI – samma mått som när märket ritas för tryck.
 */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || (!parsed.data.clubs?.length && !parsed.data.sample)) return Response.json({ error: "Ange designen och klubbarna." }, { status: 400 });
  const { variant, sample } = parsed.data;
  const given = parsed.data.template;
  const template = typeof given === "string" ? await findTemplate(given) : given;
  if (!template) return Response.json({ error: "Designen finns inte." }, { status: 404 });
  if (typeof given !== "string" && given.layers.some((l) => l.kind === "art" && sanitizeArt(l.svg) === null)) return Response.json({ error: "Grafiken innehåller något som inte är tillåtet." }, { status: 400 });
  const ids = parsed.data.clubs?.length
    ? parsed.data.clubs
    : ((await queryClubs({ q: "", county: "", sport: "", sort: "size", offset: 0, limit: sample! }))?.items.map((c) => c.id) ?? []);
  const queue = [...ids];
  const out: ClubCheck[] = [];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        const club = (await farSeKlubb(req, id)) ? await ritklubb(id, NU) : null;
        if (!club) continue;
        const r = await renderWordmark(template, club, { icon: true, ornament: true, variant });
        out.push({ id, name: club.name, notes: r.notes });
      }
    }),
  );
  const order = new Map(ids.map((id, i) => [id, i]));
  return Response.json({ checked: out.sort((a, b) => order.get(a.id)! - order.get(b.id)!) });
}
