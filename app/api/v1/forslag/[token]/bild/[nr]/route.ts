import { hamtaForslag, forslagetsRader, lasForslag } from "@/lib/forslag/forslag";
import { fetchImage, internCtx } from "@/lib/poc/content";

/** En produktbild i förslaget, ritad med serverns egen åtkomst (kunden har ingen inloggning). */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string; nr: string }> }) {
  const { token, nr } = await ctx.params;
  const id = lasForslag(token);
  const f = id ? await hamtaForslag(id) : null;
  if (!f) return new Response("Hittades inte", { status: 404 });
  const rad = (await forslagetsRader(f))[Number(nr)];
  const bild = rad?.mockupUrl ? await fetchImage(rad.mockupUrl, await internCtx()) : null;
  if (!bild) return new Response("Hittades inte", { status: 404 });
  const typ = bild[0] === 0x89 ? "image/png" : "image/jpeg";
  return new Response(new Uint8Array(bild), { headers: { "Content-Type": typ, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}
