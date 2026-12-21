import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";
import { aiBild, aiBilderna, draftImage, draftNewsletter, fetchCtx, getDraft, isMediaKind, MEDIA_FORMAT, mailText } from "@/lib/poc/content";
import { godkantMaterial } from "@/lib/poc/material";
import { paketNamn, paketZip } from "@/lib/poc/materialPaket";

export const maxDuration = 120;

/**
 * Innehållspaketets filer: bildformaten som `<format>.jpg` (story, inlagg, kvadrat, banner, affisch, saljblad – se
 * MEDIA_FORMAT i lib/poc/content.ts), AI-bilderna märkta som `aibild-<slag>-<klubbprodukt>.jpg`, `nyhetsbrev.html`,
 * `mejl.txt` och paketet som `paket.zip`: bara det godkända, eller med `?allt=1` allt för internt bruk. Bilderna ritas
 * första gången de hämtas och sparas. Kräver Crafts inloggning.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; fil: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return new Response("Logga in som Craft.", { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id, fil } = await ctx.params;
  const draft = await getDraft(id, bolag).catch(() => null);
  if (!draft) return new Response("Hittades inte", { status: 404 });
  try {
    const at = fetchCtx(req);
    const kind = fil.endsWith(".jpg") ? fil.slice(0, -4) : "";
    if (isMediaKind(kind)) {
      const jpg = await draftImage(draft, kind, at);
      const download = new URL(req.url).searchParams.has("ladda");
      return new Response(new Uint8Array(jpg), {
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "private, max-age=300",
          ...(download ? { "Content-Disposition": `attachment; filename="${MEDIA_FORMAT[kind].fil}"` } : {}),
        },
      });
    }
    if (fil === "nyhetsbrev.html") return new Response(await draftNewsletter(draft), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
    if (fil === "mejl.txt") return new Response(mailText(draft.mail), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
    const ai = /^aibild-(miljo|plagg)-([a-z0-9-]{1,40})\.jpg$/.exec(fil);
    if (ai) {
      const rad = (await aiBilderna([draft])).get(draft.id)?.find((b) => b.kind === ai[1] && b.produkt.id === ai[2]);
      const jpg = rad ? await aiBild(draft, rad.url) : null;
      if (!jpg) return new Response("Hittades inte", { status: 404 });
      return new Response(new Uint8Array(jpg), {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-cache", ...(new URL(req.url).searchParams.has("ladda") ? { "Content-Disposition": `attachment; filename="ai-bild-${ai[1] === "miljo" ? "i-miljo" : "plagget"}.jpg"` } : {}) },
      });
    }
    if (fil === "paket.zip") {
      const allt = new URL(req.url).searchParams.has("allt");
      const godkanda = allt ? null : new Set((await godkantMaterial([draft.id])).get(draft.id)?.keys() ?? []);
      if (godkanda && !godkanda.size) return new Response("Inget material är godkänt än.", { status: 409 });
      const zip = await paketZip({ draft, bilder: (await aiBilderna([draft])).get(draft.id) ?? [] }, godkanda, at);
      return new Response(new Uint8Array(zip), {
        headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${paketNamn(draft, allt)}"`, "Cache-Control": "private, no-store" },
      });
    }
    return new Response("Hittades inte", { status: 404 });
  } catch (e) {
    console.error("craft/innehall/filer", id, fil, e instanceof Error ? e.message : e);
    return new Response("Kunde inte göra filen", { status: 500 });
  }
}
