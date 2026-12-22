import { farSeKlubb } from "@/lib/koppling/bildatkomst";
import { CLUB_ID } from "@/lib/newwave/clubRegistry";
import { logga } from "@/lib/register/klubbar";
import { arMarkesHash, markesFiler } from "@/lib/register/marke";

/**
 * Klubbens märke uppladdat för hand i klubbregistret. `?v=<nyckel>` är ett bestämt märke (lib/register/marke.ts): vektorn
 * ritad som bild, eller med `&o=1` originalet. Det ändras aldrig och får sparas i webbläsaren. Utan `v` är det klubbens
 * senaste. SVG skickas med en stängd innehållspolicy.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!CLUB_ID.test(id) || !(await farSeKlubb(req, id))) return new Response("Hittades inte", { status: 404 });
  const q = new URL(req.url).searchParams;
  const v = q.get("v");
  let bild: { bytes: Buffer; typ: string } | null;
  if (v) {
    const m = arMarkesHash(v) ? await markesFiler(id, v) : null;
    bild = !m ? null : m.png && !q.has("o") ? { bytes: m.png, typ: "image/png" } : { bytes: m.original, typ: m.typ };
  } else bild = await logga(id);
  if (!bild) return new Response("Hittades inte", { status: 404 });
  return new Response(new Uint8Array(bild.bytes), {
    headers: { "Content-Type": bild.typ, "Cache-Control": v ? "private, max-age=31536000, immutable" : "private, max-age=300", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "X-Content-Type-Options": "nosniff" },
  });
}
