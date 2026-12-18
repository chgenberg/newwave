import { clientIp, createLimiter } from "@/lib/demoLimit";
import { kontrolleraPersonlig, personligForhandsbild, rensaPersonlig } from "@/lib/poc/personlig";
import { getClubProduct } from "@/lib/poc/store";

export const maxDuration = 60;

/** Stickningen är tung: högst 60 förhandsbilder per besökare och 600 totalt i timmen. */
const sparr = createLimiter(() => ({ perKey: 60, global: 600, windowMs: 60 * 60 * 1000 }));

/**
 * Stick on demand (krav 12.2): förhandsbilden av klubbens halsduk med kundens namn och nummer, efter stickeriets
 * kontroll. `?cp=<klubbprodukt>&namn=ELLA&nummer=7`. Svar: JPEG, eller 400 med `{ error }` när namnet inte går att sticka.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const p = rensaPersonlig({ namn: q.get("namn"), nummer: q.get("nummer") });
  if ("fel" in p) return Response.json({ error: p.fel }, { status: 400 });
  const produkt = await getClubProduct(q.get("cp") ?? "", null).catch(() => null);
  if (!produkt) return Response.json({ error: "Produkten finns inte." }, { status: 404 });
  const v = sparr.take(clientIp(req));
  if (!v.ok) return Response.json({ error: "Många förhandsbilder på kort tid. Försök igen om en stund." }, { status: 429, headers: { "Retry-After": String(v.retryAfterSec) } });
  const k = await kontrolleraPersonlig(produkt, p);
  if (!k.ok) return Response.json({ error: k.fel }, { status: 400 });
  const bild = await personligForhandsbild(produkt, p);
  if (!bild) return Response.json({ error: "Förhandsbilden gick inte att göra." }, { status: 500 });
  return new Response(new Uint8Array(bild), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
