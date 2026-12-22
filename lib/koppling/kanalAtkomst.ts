import { clientIp, createLimiter } from "@/lib/demoLimit";
import { keyOk, shopKey } from "@/lib/poc/auth";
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

/** Butiken bakom orderanropets nyckel: den egna shoppens nyckel ur miljön (`{}`), eller en försäljningskanal med sin nyckel. */
export async function butikFran(req: Request): Promise<{ kanal?: Kanal } | null> {
  const nyckel = nyckelUr(req);
  if (keyOk(nyckel, shopKey())) return {};
  const kanal = await kanalMedNyckel(nyckel);
  return kanal ? { kanal } : null;
}
