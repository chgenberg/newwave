import { z } from "zod";
import { readJson } from "@/lib/demoLimit";
import { kanalFran } from "@/lib/koppling/kanalAtkomst";
import { sparaKanalstatus } from "@/lib/koppling/flode";

const Body = z.object({
  products: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        status: z.enum(["published", "unpublished", "error"]),
        message: z.string().max(2000).optional(),
        externalId: z.string().max(200).optional(),
        url: z.url({ protocol: /^https?$/ }).max(500).optional(),
      }),
    )
    .min(1)
    .max(500),
});

/** Webbshoppen berättar vad som hände med produkterna: publicerad, avpublicerad eller fel med en text. Syns på kanalen. */
export async function POST(req: Request) {
  const k = await kanalFran(req);
  if (k instanceof Response) return k;
  const body = await readJson(req, 500_000);
  if (body === undefined) return Response.json({ error: "Kroppen är för stor" }, { status: 413 });
  const v = Body.safeParse(body);
  if (!v.success) return Response.json({ error: "Ogiltig kropp", issues: v.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 400 });
  try {
    return Response.json(await sparaKanalstatus(k, v.data.products));
  } catch (e) {
    console.error("kanal/status", k.id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Beskeden gick inte att spara just nu." }, { status: 500 });
  }
}
