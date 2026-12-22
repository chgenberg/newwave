import { filunderlag, innehallet } from "@/lib/salj/dokument";
import { oppna } from "@/lib/salj/delning";
import { FILER, filnamn, isFilslag, saljfil } from "@/lib/salj/fil";

export const maxDuration = 300;

/**
 * Säljmaterialet som fil (krav 8.1 och 14.3): `pdf`, `pptx` eller `zip` (sidorna som bilder). Länken avgör vilket
 * dokument: den som delats, som går att återkalla, eller korttidslänken i portalen och dashboarden (lib/salj/delning.ts).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string; fil: string }> }) {
  const { token, fil } = await ctx.params;
  if (!isFilslag(fil)) return new Response("Hittades inte", { status: 404 });
  const o = await oppna(token);
  if (!o) return new Response("Länken gäller inte längre.", { status: 404 });
  try {
    const i = await innehallet(o.dokument);
    if (!i.ytor.length) return new Response("Det finns inga sidor.", { status: 404 });
    const data = await saljfil(filunderlag(o.dokument, i), fil);
    return new Response(new Uint8Array(data), {
      headers: { "Content-Type": FILER[fil], "Content-Disposition": `attachment; filename="${filnamn(o.dokument.titel)}.${fil}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (e) {
    console.error("salj/fil", fil, e instanceof Error ? e.message : e);
    return new Response("Kunde inte göra filen.", { status: 500 });
  }
}
