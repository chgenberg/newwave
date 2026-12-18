import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { designIdsOf, oversikt } from "@/components/poc/craft/socialaOversikt";
import { roleFromRequest } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Det som skapats för en godkänd klubbkollektion, klubb för klubb: produkterna (med det 3D-vyn behöver), utkastet med
 * texter och filer, och fotografierna. `GET ?design=a,b&offset=0&limit=12`, eller `&klubb=<id>` för en enda klubb.
 * Bara läsning – inget foto beställs och inget skickas. Kräver Crafts inloggning.
 */
export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const q = new URL(req.url).searchParams;
  const ids = designIdsOf(q.get("design"));
  if (!ids.length) return Response.json({ error: "Ange designen." }, { status: 400 });
  try {
    const svar = await oversikt(ids, { bolag, offset: Number(q.get("offset")) || 0, limit: Number(q.get("limit")) || undefined, klubb: q.get("klubb") ?? undefined });
    if (!svar) return Response.json({ error: "Designen finns inte." }, { status: 404 });
    return Response.json(svar, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("craft/innehall/oversikt", ids.join(","), e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte läsa det som skapats." }, { status: 500 });
  }
}
