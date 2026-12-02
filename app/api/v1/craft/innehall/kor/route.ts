import { drivKoerna } from "@/lib/poc/fotoko";
import { roleFromRequest } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Driver på köerna för klubbarnas material medan sidan Sociala medier står öppen: fotografierna först, sedan filmerna
 * för klubbarna vars fotografier är klara (lib/poc/fotoko.ts). Serverns timer gör samma sak en gång i minuten; det här
 * gör att det går direkt. Fotografierna har samma gräns per timme som annars, och inget skickas till någon.
 * Svaret är hur mycket som blev gjort i anropet. Kräver Crafts inloggning.
 */
export async function POST(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  try {
    return Response.json(await drivKoerna(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("craft/innehall/kor", e instanceof Error ? e.message : e);
    return Response.json({ error: "Kön gick inte att köra just nu." }, { status: 500 });
  }
}
