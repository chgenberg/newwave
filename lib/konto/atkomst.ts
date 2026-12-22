import { redirect } from "next/navigation";
import { KANAL_AV, type Kanal, kanalPa } from "@/lib/bolag/publicering";
import { hasRole, requireRole, roleFromRequest } from "@/lib/poc/auth";
import { CRAFT } from "./bolag";
import { arKlubbsparr, type Behorighet, BEHORIGHETER, type Roll } from "./roller";
import { behorighetFran, type IBolag, inloggad, inloggningFran, kravBehorighet, type Krav, PORTAL } from "./session";

/**
 * Vem som får göra något som kräver en behörighet, i båda lägena: med personliga konton (lib/konto) gäller användarens
 * behörigheter i det valda bolaget (rollens, med det administratören har ändrat för personen); utan konto (Crafts
 * gemensamma lösenord, innan KONTON=pa) gäller Crafts inloggning, som förut, och då arbetar man i Craft.
 */
/** `roll` är null utan konto (Crafts gemensamma lösenord), som räknas som Crafts personal med alla behörigheter. */
export type Behorig = { userId: string; companyId: string; namn: string; roll: Roll | null; behorigheter: readonly Behorighet[] };

/** Den behörige ur en inloggning i ett valt bolag. */
export const behorigUr = (inne: IBolag): Behorig => ({ userId: inne.user.id, companyId: inne.company.id, namn: inne.user.name || inne.user.email, roll: inne.role, behorigheter: inne.behorigheter });
const GEMENSAM: Behorig = { userId: "craft", companyId: CRAFT, namn: "Craft", roll: null, behorigheter: BEHORIGHETER };

/** Får den behörige också det här? För knappar och fält på en sida som kräver något annat. */
export const far = (v: Pick<Behorig, "behorigheter">, b: Behorighet) => v.behorigheter.includes(b);

/** För serversidor och serveråtgärder: den behörige, annars till inloggningen eller sidan om behörighet. */
export async function behorig(b: Krav, till: string): Promise<Behorig> {
  if (await inloggad()) return behorigUr(await kravBehorighet(b, till));
  await requireRole("craft", till);
  return GEMENSAM;
}

/**
 * Som `behorig`, för Crafts sidor som bara personalen ska nå: den med klubbspärr (säljare, partner, klubb) skickas till
 * portalen. Kontrollen står i sidan och inte bara i layouten, som inte körs om vid varje sidbyte.
 */
export async function behorigPersonal(b: Krav, till: string): Promise<Behorig> {
  if (arKlubbsparr((await inloggad())?.role)) redirect(PORTAL);
  return behorig(b, till);
}

/** För routes: den behörige, eller null (svara då 401 eller 403). */
export async function behorigFran(req: Request, b: Krav): Promise<Behorig | null> {
  if (await inloggningFran(req)) {
    const inne = await behorighetFran(req, b);
    return inne ? behorigUr(inne) : null;
  }
  return (await roleFromRequest(req, "craft")) ? GEMENSAM : null;
}

/** Beskedet till den som är inloggad men saknar behörigheten. */
const SAKNAS: Partial<Record<Behorighet, string>> = {
  design: "Du får inte redigera. Be en administratör.",
  order: "Du får inte hantera ordrar. Be en administratör.",
  publicera: "Din roll får inte publicera. Be en granskare eller administratör.",
};
const saknas = (b: Behorighet) => SAKNAS[b] ?? "Du har inte rätt att göra det här.";

/** För routes: den som har en av behörigheterna, annars svaret att lämna (401 utan inloggning, 403 för den som saknar dem). */
export async function kravFran(req: Request, bs: readonly Behorighet[], nej: string): Promise<Behorig | Response> {
  const vem = await behorigFran(req, bs);
  if (vem) return vem;
  if ((await inloggningFran(req)) || (await roleFromRequest(req, "craft"))) return Response.json({ error: nej }, { status: 403 });
  return Response.json({ error: "Logga in som Craft." }, { status: 401 });
}

/**
 * För routes som ändrar något: null när anroparen har behörigheten, annars svaret att lämna. 401 utan inloggning, 403
 * för den i personalen som saknar den – rollens, eller den administratören har slagit av för personen.
 */
export async function behorighetsSparr(req: Request, b: Behorighet, utloggad = "Logga in som Craft."): Promise<Response | null> {
  if (await behorigFran(req, b)) return null;
  if ((await inloggningFran(req)) || (await roleFromRequest(req, "craft"))) return Response.json({ error: saknas(b) }, { status: 403 });
  return Response.json({ error: utloggad }, { status: 401 });
}

/** Får skapa och ändra designer, material och innehåll (rättigheten Redigera). */
export const redigeringsSparr = (req: Request, utloggad?: string) => behorighetsSparr(req, "design", utloggad);

/**
 * För routes som når utanför bolaget: shopparna, New Waves API och mejlen till klubbarna. Med `kanal` gäller också
 * bolagets egen inställning (lib/bolag/publicering.ts): är kanalen avstängd publicerar ingen i bolaget dit.
 */
export async function publiceringsSparr(req: Request, kanal?: Kanal): Promise<Response | null> {
  const sparr = await behorighetsSparr(req, "publicera");
  if (sparr || !kanal) return sparr;
  const v = await behorigFran(req, "publicera");
  return v && (await kanalPa(v.companyId, kanal)) ? null : Response.json({ error: KANAL_AV[kanal] }, { status: 403 });
}

/** För serveråtgärder som visar felet där man står: beskedet när behörigheten saknas, annars null. */
export async function atgardSparr(b: Behorighet): Promise<string | null> {
  const inne = await inloggad();
  if (inne?.company && inne.behorigheter.includes(b)) return null;
  if (!inne && (await hasRole("craft"))) return null;
  return inne ? saknas(b) : "Du är utloggad. Ladda om sidan och logga in som Craft igen.";
}
