import { getDraft, internCtx } from "@/lib/poc/content";
import { godkantMaterial, lasDelning } from "@/lib/poc/material";
import { deladFil, deladZip, deladZipNamn } from "@/lib/poc/materialPaket";

export const maxDuration = 120;

/**
 * Det delade klubbmaterialet (krav 8.4): en godkänd fil (`<format>.jpg`, `nyhetsbrev.html`, `texter.txt`) eller hela
 * paketet (`paket.zip`). Länken är signerad och gäller i 30 dagar; inget som inte är godkänt lämnas ut.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string; fil: string }> }) {
  const { token, fil } = await ctx.params;
  const id = lasDelning(token);
  const draft = id ? await getDraft(id, null).catch(() => null) : null;
  if (!draft) return new Response("Länken har gått ut eller finns inte.", { status: 404 });
  const godkanda = new Set((await godkantMaterial([draft.id])).get(draft.id)?.keys() ?? []);
  try {
    const at = await internCtx();
    if (fil === "paket.zip") {
      if (!godkanda.size) return new Response("Inget material är godkänt än.", { status: 404 });
      return new Response(new Uint8Array(await deladZip(draft, godkanda, at)), {
        headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${deladZipNamn(draft)}"`, "Cache-Control": "private, no-store" },
      });
    }
    const f = await deladFil(draft, godkanda, fil, at);
    if (!f) return new Response("Hittades inte", { status: 404 });
    const body = typeof f.data === "string" ? f.data : new Uint8Array(f.data);
    return new Response(body, {
      headers: {
        "Content-Type": f.typ,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        ...(fil.endsWith(".html") ? { "Content-Security-Policy": "default-src 'none'; img-src * data:; style-src 'unsafe-inline'" } : {}),
        ...(new URL(_req.url).searchParams.has("ladda") ? { "Content-Disposition": `attachment; filename="${f.namn}"` } : {}),
      },
    });
  } catch (e) {
    console.error("material", fil, e instanceof Error ? e.message : e);
    return new Response("Kunde inte göra filen", { status: 500 });
  }
}
