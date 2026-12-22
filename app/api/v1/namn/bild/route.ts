import { clientIp, createLimiter } from "@/lib/demoLimit";
import { inloggningFran } from "@/lib/konto/session";
import { hash } from "@/lib/konto/token";
import { farSeProdukt } from "@/lib/koppling/bildatkomst";
import { nyckelUr } from "@/lib/koppling/kanaler";
import { namnetsBild } from "@/lib/namn/val";
import { designensBolag, getClubProduct } from "@/lib/poc/store";

export const maxDuration = 60;

/**
 * Som förhandsbilden av en halsduk med namn: högst 60 bilder per besökare och 600 totalt i timmen. En butik, och en
 * inloggad som fyller i ett helt lag, får 600 var och räknas för sig.
 */
const sparr = createLimiter(() => ({ perKey: 60, global: 600, windowMs: 60 * 60 * 1000 }));
const inloggade = createLimiter(() => ({ perKey: 600, global: 3000, windowMs: 60 * 60 * 1000 }));
const butiker = createLimiter(() => ({ perKey: 600, global: 1200, windowMs: 60 * 60 * 1000 }));

/**
 * Plagget med beställarens namn och nummer, som det trycks: `?cp=<klubbprodukt>&namn=ANDERSSON&nummer=10`. Svar: JPEG,
 * eller 400 med `{ error }` när namnet inte går att trycka. Utan namn och nummer visas ett exempel. Vägen är öppen i
 * proxyn och kontrollerar själv vem som frågar: en inloggad, butikens egen shop, eller en ansluten butik med sin nyckel
 * i `x-api-key` (lib/koppling/bildatkomst.ts).
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const produkt = await getClubProduct(q.get("cp") ?? "", null).catch(() => null);
  if (!produkt || !(await farSeProdukt(req, produkt))) return Response.json({ error: "Produkten finns inte." }, { status: 404 });
  const nyckel = nyckelUr(req);
  const inne = nyckel ? null : await inloggningFran(req);
  const v = nyckel ? butiker.take(hash(nyckel)) : inne ? inloggade.take(inne.user.id) : sparr.take(clientIp(req));
  if (!v.ok) return Response.json({ error: "Många förhandsbilder på kort tid. Försök igen om en stund." }, { status: 429, headers: { "Retry-After": String(v.retryAfterSec) } });
  const size = Math.min(1000, Math.max(300, Math.round(Number(q.get("s")) || 720)));
  try {
    const r = await namnetsBild(produkt, { namn: q.get("namn"), nummer: q.get("nummer") }, await designensBolag(produkt.designId), size);
    if ("fel" in r) return Response.json({ error: r.fel }, { status: r.status });
    return new Response(new Uint8Array(r.bild), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=600" } });
  } catch (e) {
    console.error("namn/bild", produkt.id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Förhandsbilden gick inte att göra." }, { status: 500 });
  }
}
