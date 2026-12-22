import { aiBilderna, getDraft, internCtx, nyhetsbrevBild } from "@/lib/poc/content";
import { lasBildlank } from "@/lib/poc/delning";
import { filmSvar } from "@/lib/poc/filSvar";
import { godkantMaterial, lasDelning } from "@/lib/poc/material";
import { deladFil, materialetsSprak, paketNamn, paketZip } from "@/lib/poc/materialPaket";

export const maxDuration = 120;

/**
 * Det delade klubbmaterialet (krav 8.4): en godkänd fil (lib/poc/materialPaket.ts) eller hela paketet (`paket.zip`).
 * Länken är signerad och gäller i 30 dagar; inget som inte är godkänt lämnas ut. Med nyhetsbrevets egen nyckel ger
 * samma adress bara bilderna i brevet (`marke.png`, `produkt-<id>.jpg`), i ett år: mottagarna är aldrig inloggade.
 */
export async function GET(req: Request, ctx: { params: Promise<{ token: string; fil: string }> }) {
  const { token, fil } = await ctx.params;
  try {
    const brev = lasBildlank(token);
    if (brev) {
      const draft = await getDraft(brev, null);
      const bild = draft ? await nyhetsbrevBild(draft, fil, await internCtx()) : null;
      if (!bild) return new Response("Hittades inte", { status: 404 });
      return new Response(new Uint8Array(bild.data), { headers: { "Content-Type": bild.typ, "Cache-Control": "public, max-age=604800", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "cross-origin" } });
    }
    const id = lasDelning(token);
    const draft = id ? await getDraft(id, null) : null;
    if (!draft) return new Response("Länken har gått ut eller finns inte.", { status: 404 });
    const [godkant, bilder] = await Promise.all([godkantMaterial([draft.id]), aiBilderna([draft])]);
    const godkanda = new Set(godkant.get(draft.id)?.keys() ?? []);
    const u = { draft, bilder: bilder.get(draft.id) ?? [] };
    const at = await internCtx();
    if (fil === "paket.zip") {
      if (!godkanda.size) return new Response("Inget material är godkänt än.", { status: 404 });
      return new Response(new Uint8Array(await paketZip(u, godkanda, at)), {
        headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${paketNamn(draft, false, await materialetsSprak(draft))}"`, "Cache-Control": "private, no-store" },
      });
    }
    const f = await deladFil(u, godkanda, fil, at);
    if (!f) return new Response("Hittades inte", { status: 404 });
    const huvuden: Record<string, string> = {
      "Content-Type": f.typ,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      ...(fil.endsWith(".html") ? { "Content-Security-Policy": "default-src 'none'; img-src * data:; style-src 'unsafe-inline'" } : {}),
      ...(new URL(req.url).searchParams.has("ladda") ? { "Content-Disposition": `attachment; filename="${f.namn}"` } : {}),
    };
    if (f.typ === "video/mp4") return filmSvar(req, f.data as Buffer, huvuden);
    return new Response(typeof f.data === "string" ? f.data : new Uint8Array(f.data), { headers: huvuden });
  } catch (e) {
    console.error("material", fil, e instanceof Error ? e.message : e);
    return new Response("Kunde inte göra filen", { status: 500 });
  }
}
