import { publicOrigin } from "@/lib/origin";
import { kanalFran } from "@/lib/koppling/kanalAtkomst";
import { kanalensFlode, markeraHamtad, shopifyCsv } from "@/lib/koppling/flode";

export const dynamic = "force-dynamic";

/**
 * Produktflödet till en ansluten webbshop: kanalens publicerade produkter, `?page=1&per=100&clubId=`. Med `format=csv`
 * kommer alla produkter i Shopifys importformat. Kräver kanalens nyckel i `x-api-key` eller `Authorization: Bearer`.
 */
export async function GET(req: Request) {
  const k = await kanalFran(req);
  if (k instanceof Response) return k;
  const q = new URL(req.url).searchParams;
  const origin = publicOrigin(req);
  try {
    await markeraHamtad(k.id);
    if (q.get("format") === "csv") return new Response(shopifyCsv(k, origin, k.namn), { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "private, no-store" } });
    const [page, per] = [Math.max(1, Math.floor(Number(q.get("page"))) || 1), Math.min(250, Math.max(1, Math.floor(Number(q.get("per"))) || 100))];
    const r = await kanalensFlode(k, origin, { sida: page, antal: per, klubb: q.get("clubId") || undefined });
    return Response.json({ channel: { id: k.id, name: k.namn }, page, per, total: r.total, pages: Math.max(1, Math.ceil(r.total / per)), products: r.products, removed: r.removed }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("kanal/produkter", k.id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Produkterna gick inte att läsa just nu." }, { status: 500 });
  }
}
