import { giltigBildSignatur } from "@/lib/koppling/bildatkomst";
import { fetchImage, internCtx } from "@/lib/poc/content";
import { getClubProduct } from "@/lib/poc/store";

export const maxDuration = 60;

/** Produktbilden i flödet till en webbshop: `<klubbproduktens id>.jpg?n=<signatur>`. Signaturen gäller en produkt. */
export async function GET(req: Request, ctx: { params: Promise<{ fil: string }> }) {
  const id = /^([A-Za-z0-9-]{1,80})\.jpg$/.exec((await ctx.params).fil)?.[1];
  if (!id || !giltigBildSignatur(new URL(req.url).searchParams.get("n"), id)) return new Response("Hittades inte", { status: 404 });
  const p = await getClubProduct(id, null).catch(() => null);
  const bild = p?.status === "publicerad" && p.mockupUrl ? await fetchImage(p.mockupUrl.replace(/([?&])s=\d+/, "$1s=1200"), await internCtx()).then((b) => b ?? internCtx().then((c) => fetchImage(p.mockupUrl, c))) : null;
  if (!bild) return new Response("Hittades inte", { status: 404 });
  return new Response(new Uint8Array(bild), { headers: { "Content-Type": bild[0] === 0x89 ? "image/png" : "image/jpeg", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}
