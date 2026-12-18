import { CLUB_ID } from "@/lib/newwave/clubRegistry";
import { logga } from "@/lib/register/klubbar";

/** Klubbens märke uppladdat för hand i klubbregistret (lib/register/klubbar.ts). SVG skickas med en stängd innehållspolicy. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!CLUB_ID.test(id)) return new Response("Hittades inte", { status: 404 });
  const l = await logga(id);
  if (!l) return new Response("Hittades inte", { status: 404 });
  return new Response(new Uint8Array(l.bytes), {
    headers: { "Content-Type": l.typ, "Cache-Control": "private, max-age=300", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "X-Content-Type-Options": "nosniff" },
  });
}
