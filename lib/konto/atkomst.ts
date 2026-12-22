import { requireRole, roleFromRequest } from "@/lib/poc/auth";
import { CRAFT } from "./bolag";
import type { Behorighet, Roll } from "./roller";
import { kan } from "./roller";
import { behorighetFran, inloggad, inloggningFran, kravBehorighet } from "./session";

/**
 * Vem som får göra något som kräver en behörighet, i båda lägena: med personliga konton (lib/konto) gäller rollens
 * behörighet i det valda bolaget; utan konto (Crafts gemensamma lösenord, innan KONTON=pa) gäller Crafts inloggning,
 * som förut, och då arbetar man i Craft.
 */
/** `roll` är null utan konto (Crafts gemensamma lösenord), som räknas som Crafts personal. */
export type Behorig = { userId: string; companyId: string; namn: string; roll: Roll | null };

/** För serversidor och serveråtgärder: den behörige, annars till inloggningen eller sidan om behörighet. */
export async function behorig(b: Behorighet, till: string): Promise<Behorig> {
  if (await inloggad()) {
    const inne = await kravBehorighet(b, till);
    return { userId: inne.user.id, companyId: inne.company.id, namn: inne.user.name || inne.user.email, roll: inne.role };
  }
  await requireRole("craft", till);
  return { userId: "craft", companyId: CRAFT, namn: "Craft", roll: null };
}

/** Som `behorig`, för en sida som flera roller når: det räcker med en av behörigheterna. */
export async function behorigNagon(bs: [Behorighet, ...Behorighet[]], till: string): Promise<Behorig> {
  const roll = (await inloggad())?.role;
  return behorig(bs.find((b) => kan(roll, b)) ?? bs[0], till);
}

/** För routes: den behörige, eller null (svara då 401 eller 403). */
export async function behorigFran(req: Request, b: Behorighet): Promise<Behorig | null> {
  if (await inloggningFran(req)) {
    const inne = await behorighetFran(req, b);
    return inne ? { userId: inne.user.id, companyId: inne.company.id, namn: inne.user.name || inne.user.email, roll: inne.role } : null;
  }
  return (await roleFromRequest(req, "craft")) ? { userId: "craft", companyId: CRAFT, namn: "Craft", roll: null } : null;
}

/** För routes: den som har en av behörigheterna, annars svaret att lämna (401 utan inloggning, 403 för fel roll). */
export async function kravFran(req: Request, bs: Behorighet[], nej: string): Promise<Behorig | Response> {
  for (const b of bs) {
    const vem = await behorigFran(req, b);
    if (vem) return vem;
  }
  if ((await inloggningFran(req)) || (await roleFromRequest(req, "craft"))) return Response.json({ error: nej }, { status: 403 });
  return Response.json({ error: "Logga in som Craft." }, { status: 401 });
}

/**
 * För routes som når utanför bolaget: shopparna, New Waves API och mejlen till klubbarna. Ger null när anroparen får
 * publicera, annars svaret att lämna: 401 utan inloggning, 403 för en roll utan behörigheten (designern).
 */
export async function publiceringsSparr(req: Request): Promise<Response | null> {
  if (await behorigFran(req, "publicera")) return null;
  if (await roleFromRequest(req, "craft")) return Response.json({ error: "Din roll får inte publicera. Be en granskare eller administratör." }, { status: 403 });
  return Response.json({ error: "Logga in som Craft." }, { status: 401 });
}
