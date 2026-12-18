import { hamtaForslag, lasForslag } from "@/lib/forslag/forslag";
import { forslagPdf } from "@/lib/forslag/pdf";

export const maxDuration = 120;

/** Förslaget som PDF (krav 14.3), med samma länk som sidan. */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const id = lasForslag(token);
  const f = id ? await hamtaForslag(id) : null;
  if (!f) return new Response("Länken har gått ut eller finns inte.", { status: 404 });
  try {
    const pdf = await forslagPdf(f);
    const namn = `forslag-${f.clubName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "klubb"}.pdf`;
    return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${namn}"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("forslag/pdf", e instanceof Error ? e.message : e);
    return new Response("Kunde inte göra PDF:en.", { status: 500 });
  }
}
