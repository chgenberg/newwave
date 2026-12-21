import { z } from "zod";
import { vemFran } from "@/lib/handelser/vem";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";
import { listDrafts, shopOrigin } from "@/lib/poc/content";
import { gorOmMaterial } from "@/lib/poc/gammalt";

export const maxDuration = 300;

const Id = z.string().regex(/^[a-z0-9-]{1,40}$/);
const Body = z.object({ designId: Id, /** Bara dessa utkast; annars alla i designen som blivit gamla. */ ids: z.array(Id).max(500).optional(), nyaTexter: z.boolean().optional() });

/**
 * Gör om material som blivit gammalt (krav 8.4, lib/poc/gammalt.ts), för ett utkast eller för hela designen. Det som
 * inte är gammalt rörs inte. Kräver Crafts inloggning. Svar: `{ gjorda, aiBilder }`.
 */
export async function POST(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ange designen." }, { status: 400 });
  const { designId, ids, nyaTexter } = parsed.data;
  try {
    const drafts = await listDrafts({ designId, bolag, limit: 5000, ...(ids ? { ids } : {}) });
    if (!drafts.length) return Response.json({ error: "Materialet finns inte." }, { status: 404 });
    return Response.json(await gorOmMaterial(drafts, { origin: shopOrigin(req), nyaTexter: Boolean(nyaTexter), vem: await vemFran(req), companyId: bolag }));
  } catch (e) {
    console.error("craft/innehall/gor-om", designId, e instanceof Error ? e.message : e);
    return Response.json({ error: "Materialet gick inte att göra om." }, { status: 500 });
  }
}
