import { clientIp, createLimiter } from "@/lib/demoLimit";
import { type Kanal, kanalMedNyckel, nyckelUr } from "./kanaler";

/** Fel nycklar per adress: så att det inte går att gissa sig fram. */
const fel = createLimiter(() => ({ perKey: 30, global: 3000, windowMs: 10 * 60_000 }));

/** Kanalen bakom anropets nyckel, eller svaret att lämna. */
export async function kanalFran(req: Request): Promise<Kanal | Response> {
  const k = await kanalMedNyckel(nyckelUr(req));
  if (k) return k;
  const v = fel.take(clientIp(req));
  if (!v.ok) return Response.json({ error: "För många försök. Vänta en stund." }, { status: 429, headers: { "Retry-After": String(v.retryAfterSec) } });
  return Response.json({ error: "Fel eller saknad nyckel (x-api-key eller Authorization: Bearer)" }, { status: 401 });
}
