import { nwgFotoKvadrat } from "@/lib/nwg/foto";
import type { Vinkel } from "@/lib/nwg/types";

type Ctx = { params: Promise<{ nr: string; fil: string }> };

/** `<färgkod>-<vinkel>.jpg`, t.ex. `100-fram.jpg`. */
const FIL = /^([0-9]{1,20})-(fram|bak|vanster|hoger)\.jpg$/;
const STANDARD_SIDA = 800;

/**
 * New Waves produktfoto för plagget i färgen och vinkeln, mitt på en vit kvadrat:
 * `/api/v1/nwg/foto/3410010/100-fram.jpg?s=800`. `s` är sidan i bildpunkter (200–2 000, annars 800). Fotot hämtas från
 * New Wave första gången och ligger sedan på volymen (lib/nwg/foto.ts). Byter New Wave bild får fotot nytt innehåll på
 * samma adress efter nästa synk; webbläsaren behåller sitt i högst en vecka.
 */
export async function GET(req: Request, ctx: Ctx) {
  const { nr, fil } = await ctx.params;
  const m = FIL.exec(fil);
  if (!m) return new Response("Hittades inte", { status: 404 });
  const s = Number(new URL(req.url).searchParams.get("s") || STANDARD_SIDA);
  try {
    const foto = await nwgFotoKvadrat(nr, m[1], m[2] as Vinkel, Number.isFinite(s) ? s : STANDARD_SIDA);
    if (!foto) return new Response("Hittades inte", { status: 404 });
    return new Response(new Uint8Array(foto.data), { headers: { "Content-Type": "image/jpeg", "Content-Length": String(foto.data.length), "Cache-Control": "public, max-age=604800" } });
  } catch (e) {
    console.error("nwg/foto", nr, fil, e instanceof Error ? e.message : e);
    return new Response("Fotot gick inte att hämta från New Wave", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
