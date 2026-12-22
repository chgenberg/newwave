import { publiceringsSparr } from "@/lib/konto/atkomst";
import { z } from "zod";
import { vemFran } from "@/lib/handelser/vem";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { fetchCtx } from "@/lib/poc/content";
import { klubbmejlLage, skickaDesign } from "@/lib/poc/klubbmejl";
import { designensBolag } from "@/lib/poc/store";

export const maxDuration = 300;

const Body = z.object({
  designId: z.string().regex(/^[a-z0-9-]{1,40}$/),
  /** Högst så här många mejl i det här anropet. Sidan anropar igen tills `kvar` är 0. */
  max: z.number().int().min(1).max(50).optional(),
});

/**
 * Skickar mejlen för designens oskickade utkast, ett i taget. Svar: `{ skickade, hoppade: { saknarAdress,
 * redanSkickade }, misslyckade, kvar }`. Är utskicket avstängt eller mejltjänsten inte inställd blir svaret 409.
 * Kräver Crafts inloggning.
 */
export async function POST(req: Request) {
  const sparr = await publiceringsSparr(req, "mejl");
  if (sparr) return sparr;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ange designen." }, { status: 400 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  if ((await designensBolag(parsed.data.designId)) !== bolag) return Response.json({ error: "Designen finns inte." }, { status: 404 });
  const lage = klubbmejlLage();
  if (!lage.installt) return Response.json({ error: "Mejltjänsten är inte inställd." }, { status: 409 });
  if (!lage.pa && !lage.provTill) return Response.json({ error: "Utskicket är inte påslaget." }, { status: 409 });
  try {
    return Response.json({ ...(await skickaDesign(parsed.data.designId, fetchCtx(req), { max: parsed.data.max, vem: await vemFran(req) })), prov: Boolean(lage.provTill) });
  } catch (e) {
    console.error("craft/innehall/skicka", parsed.data.designId, e instanceof Error ? e.message : e);
    return Response.json({ error: "Mejlen gick inte att skicka." }, { status: 500 });
  }
}
