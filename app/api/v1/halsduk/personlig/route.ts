import { clientIp, createLimiter } from "@/lib/demoLimit";
import { textStopp } from "@/lib/halsduk/ord";
import { hash } from "@/lib/konto/token";
import { farSeProdukt } from "@/lib/koppling/bildatkomst";
import { nyckelUr } from "@/lib/koppling/kanaler";
import { kontrolleraPersonlig, personligForhandsbild, rensaPersonlig } from "@/lib/poc/personlig";
import { designensBolag, getClubProduct } from "@/lib/poc/store";

export const maxDuration = 60;

/** Stickningen är tung: högst 60 förhandsbilder per besökare och 600 totalt i timmen. */
const sparr = createLimiter(() => ({ perKey: 60, global: 600, windowMs: 60 * 60 * 1000 }));
/** En butiks egen nyckel: högst 600 i timmen. */
const butiker = createLimiter(() => ({ perKey: 600, global: 1200, windowMs: 60 * 60 * 1000 }));

/**
 * Stick on demand (krav 12.2): förhandsbilden av klubbens halsduk med kundens namn och nummer, efter stickeriets
 * kontroll. `?cp=<klubbprodukt>&namn=ELLA&nummer=7`, eller kundens egen text: `?cp=<klubbprodukt>&text=GRATTIS%0AFARMOR`
 * (högst två rader, `%0A` emellan). Svar: JPEG, eller 400 med `{ error }` när namnet eller texten inte går att sticka.
 * Vägen är öppen i proxyn och kontrollerar själv vem som frågar: en inloggad, butikens egen shop, eller en ansluten
 * butik med sin nyckel i `x-api-key` (lib/koppling/bildatkomst.ts).
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const p = rensaPersonlig({ namn: q.get("namn"), nummer: q.get("nummer"), text: q.get("text") });
  if ("fel" in p) return Response.json({ error: p.fel }, { status: 400 });
  const produkt = await getClubProduct(q.get("cp") ?? "", null).catch(() => null);
  if (!produkt || !(await farSeProdukt(req, produkt))) return Response.json({ error: "Produkten finns inte." }, { status: 404 });
  // En ansluten butik frågar från en och samma adress för alla sina kunder: då räknas butikens nyckel.
  const nyckel = nyckelUr(req);
  const v = (nyckel ? butiker : sparr).take(nyckel ? hash(nyckel) : clientIp(req));
  if (!v.ok) return Response.json({ error: "Många förhandsbilder på kort tid. Försök igen om en stund." }, { status: 429, headers: { "Retry-After": String(v.retryAfterSec) } });
  const sparrad = await textStopp(await designensBolag(produkt.designId), [p.namn, p.nummer, ...(p.text?.split("\n") ?? [])]);
  if (sparrad) return Response.json({ error: sparrad }, { status: 400 });
  const k = await kontrolleraPersonlig(produkt, p);
  if (!k.ok) return Response.json({ error: k.fel }, { status: 400 });
  const bild = await personligForhandsbild(produkt, p);
  if (!bild) return Response.json({ error: "Förhandsbilden gick inte att göra." }, { status: 500 });
  return new Response(new Uint8Array(bild), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
