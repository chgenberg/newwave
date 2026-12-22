import { kravFran } from "@/lib/konto/atkomst";
import { drivKoerna } from "@/lib/poc/fotoko";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Driver på köerna för klubbarnas material medan sidan Sociala medier står öppen: fotografierna först, sedan filmerna
 * för klubbarna vars fotografier är klara (lib/poc/fotoko.ts). Serverns timer gör samma sak en gång i minuten; det här
 * gör att det går direkt. Fotografierna har samma gräns per timme som annars, och inget skickas till någon.
 * Svaret är hur mycket som blev gjort i anropet. Kräver rättigheten Redigera eller Publicera:
 * fotografierna är AI-anrop.
 */
export async function POST(req: Request) {
  const vem = await kravFran(req, ["design", "publicera"], "Du får inte skapa material.");
  if (vem instanceof Response) return vem;
  try {
    return Response.json(await drivKoerna(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("craft/innehall/kor", e instanceof Error ? e.message : e);
    return Response.json({ error: "Kön gick inte att köra just nu." }, { status: 500 });
  }
}
