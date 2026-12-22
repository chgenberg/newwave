import { redirect } from "next/navigation";
import { type Behorig, behorigFran, behorigUr } from "@/lib/konto/atkomst";
import { anvandarensKund } from "@/lib/konto/kund";
import { anvandarensKlubbar, type Inloggning } from "@/lib/konto/repo";
import { arKlubbsparr, type Behorighet, type Roll } from "@/lib/konto/roller";
import { har, inloggningFran, INGEN_BEHORIGHET, kravInloggning } from "@/lib/konto/session";
import type { Kanal } from "./order";

/**
 * Vilka ordrar någon ser (krav 14.4). Personalen ser bolagets alla. Säljaren ser allt för sina klubbar. En partner ser
 * bara sina egna och företagets ordrar: två partners med samma klubb ser aldrig varandras. En klubbanvändare ser
 * klubbens ordrar, utom partnernas (med deras priser) och dem som hör till ett annat företag.
 */
export type Insyn = { klubbar: string[]; userId: string; kundId: string | null; roll: Extract<Roll, "saljare" | "partner" | "klubb"> };

/** Den som får se beställningarna i dashboarden: får beställa, godkänna eller hantera order. */
export const SER_ORDRAR: readonly Behorighet[] = ["bestalla", "godkanna", "order"];

/** Villkoret i SQL, med parametrarna från och med `n` (fyra stycken, `insynParam`). */
export const insynSql = (n: number) =>
  `($${n}::text[] IS NULL OR club_id = ANY($${n})) AND ($${n + 1}::text IS NULL OR $${n + 1} = 'saljare' OR skapad_av = $${n + 2} OR kund_id = $${n + 3} OR ($${n + 1} = 'klubb' AND kund_id IS NULL AND kanal <> 'partner'))`;
export const insynParam = (i: Insyn | string[] | undefined): unknown[] => (!i ? [null, null, null, null] : Array.isArray(i) ? [i, null, null, null] : [i.klubbar, i.roll, i.userId, i.kundId]);

/** Insynen för den behörige; undefined för personalen. */
export async function insynFor(v: Pick<Behorig, "userId" | "companyId" | "roll">): Promise<Insyn | undefined> {
  if (!v.roll || !arKlubbsparr(v.roll)) return undefined;
  const [klubbar, kund] = await Promise.all([anvandarensKlubbar(v.userId, v.companyId), anvandarensKund(v.userId, v.companyId)]);
  return { klubbar, userId: v.userId, kundId: kund?.id ?? null, roll: v.roll as Insyn["roll"] };
}

export const kanalFor = (roll: Roll | null): Kanal => (roll === "klubb" || roll === "partner" || roll === "saljare" ? roll : "personal");

/**
 * Den som får vara i portalen: alla med klubbspärr – också den som administratören har tagit bort beställningarna för,
 * som fortfarande ser sina ordrar och sitt material – och personal som får beställa.
 */
export const narPortalen = (inne: Pick<Inloggning, "role" | "behorigheter">) => arKlubbsparr(inne.role) || har(inne, "bestalla");

export async function iPortalen(till: string): Promise<Behorig> {
  const inne = await kravInloggning(till);
  if (!narPortalen(inne)) redirect(`${INGEN_BEHORIGHET}?behov=bestalla`);
  return behorigUr(inne);
}

/** För routes: den som får se ordrar, med sin insyn, eller null. */
export async function ordrarFran(req: Request): Promise<{ v: Behorig; insyn: Insyn | undefined } | null> {
  const inne = await inloggningFran(req);
  const v = inne?.company && inne.role && arKlubbsparr(inne.role) ? behorigUr({ ...inne, company: inne.company, role: inne.role }) : await behorigFran(req, SER_ORDRAR);
  return v ? { v, insyn: await insynFor(v) } : null;
}
