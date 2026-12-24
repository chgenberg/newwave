import { ordboksfil } from "@/lib/oversatt/fil";
import type { Sprakkod } from "@/lib/oversatt/motor";

/** Ordboken för ett språk (lib/oversatt). Öppen för alla: inloggningssidorna behöver den, och den bär bara gränssnittets texter. */
export async function GET(_req: Request, { params }: { params: Promise<{ fil: string }> }) {
  const m = /^(nb|da|de)-([a-f0-9]{12})\.js$/.exec((await params).fil);
  if (!m) return new Response("Hittades inte.", { status: 404 });
  const { kropp, adress } = ordboksfil(m[1] as Sprakkod);
  // En äldre adress (en flik som var öppen under en driftsättning) får den nya ordboken, men sparar den inte.
  const samma = adress.endsWith(m[0]);
  return new Response(kropp, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": samma ? "public, max-age=31536000, immutable" : "no-store" } });
}
