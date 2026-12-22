import { type Insyn, insynFor } from "@/lib/b2b/insyn";
import { type Behorig, behorig, behorigPersonal, far } from "@/lib/konto/atkomst";
import { anvandarensKund } from "@/lib/konto/kund";
import { anvandarensTillatna, tillatnaKlubbar } from "@/lib/konto/repo";
import type { Behorighet } from "@/lib/konto/roller";
import { inloggad } from "@/lib/konto/session";
import { type Dokument, type Dokumentrad, farDokument, hamtaDokument, listaDokument, type Skapare } from "./dokument";
import type { Prisslag } from "./underlag";

/**
 * Vem som får göra säljmaterial och förslag: säljaren och partnern för sina klubbar (`salj`), och personalen som
 * skapar designer. Samma kontroll för portalen, dashboarden och serveråtgärderna; klubbarna och dokumenten prövas mot
 * personens egen insyn varje gång.
 */
export const SALJER: readonly Behorighet[] = ["salj", "design"];
/** De som skriver säljargumenten och uppgifterna i allt material: administratören. */
export const SKRIVER: Behorighet = "anvandare";

export type Saljare = { v: Behorig; insyn: Insyn | undefined; av: Skapare };

async function saljaren(v: Behorig): Promise<Saljare> {
  const [insyn, inne, kund] = await Promise.all([insynFor(v), inloggad(), v.roll ? anvandarensKund(v.userId, v.companyId) : null]);
  return { v, insyn, av: { userId: v.userId, namn: v.namn, epost: inne?.user.email ?? "", kundId: kund?.id ?? null } };
}
export const saljare = async (till: string): Promise<Saljare> => saljaren(await behorig(SALJER, till));
/** För Crafts dashboard: bara personalen. */
export const saljarePersonal = async (till: string): Promise<Saljare> => saljaren(await behorigPersonal(SALJER, till));

/** Klubbarna bland `ids` som personen får arbeta med. */
export const minaKlubbar = (s: Saljare, ids: string[]): Promise<string[]> => (s.v.roll ? anvandarensTillatna({ userId: s.v.userId, companyId: s.v.companyId, roll: s.v.roll }, ids) : tillatnaKlubbar(s.v.companyId, ids));

/** Den som inte får se prislistan kan inte heller visa den för någon annan. Shoppens priser är öppna för alla. */
export const tillatetPris = (s: Saljare, pris: Prisslag): Prisslag => (pris === "lista" && !far(s.v, "priser") ? "inga" : pris);

/** Ett material med prislistans priser ser bara den som får se prislistan, också när en kollega har gjort det. */
const farPriserna = (s: Saljare, d: Dokument) => tillatetPris(s, d.pris) === d.pris;

/** Dokumenten som personen får se, de senast ändrade först. */
export const minaDokument = async (s: Saljare): Promise<Dokumentrad[]> => (await listaDokument(s.v.companyId, s.insyn)).filter((d) => farPriserna(s, d));

/** Dokumentet när personen får se det, annars null. */
export async function mittDokument(s: Saljare, id: string): Promise<Dokument | null> {
  const d = await hamtaDokument(id, s.v.companyId);
  return d && farPriserna(s, d) && (await farDokument(d, s.insyn)) ? d : null;
}
