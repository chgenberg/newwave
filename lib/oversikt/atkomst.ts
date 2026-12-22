import { type Behorig, behorigFran, behorigPersonal, far } from "@/lib/konto/atkomst";
import { CRAFT } from "@/lib/konto/bolag";
import type { Medlemskap } from "@/lib/konto/repo";
import { arKlubbsparr } from "@/lib/konto/roller";
import { inloggad, inloggningFran } from "@/lib/konto/session";

/**
 * Vem som får se vilket bolags siffror (krav U2 13.2). Den som hör till flera bolag kan se dem ett i taget eller sida
 * vid sida, men bara de bolag där personen själv är medlem, får se rapporter och inte är spärrad till egna klubbar.
 * Beloppen följer rättigheten Se priser i det bolaget. Ett annat bolag i adressen ger det man arbetar i.
 */
export type SynligtBolag = { id: string; namn: string; belopp: boolean };
export type Rapport = {
  vem: Behorig;
  /** Bolaget siffrorna gäller. */
  bolag: SynligtBolag;
  /** Alla bolag personen får se rapporter för, det man arbetar i först. */
  bolagen: SynligtBolag[];
  /** Gäller siffrorna bolaget man arbetar i? Annars går det bara att titta: allt som ändrar något görs i det egna. */
  eget: boolean;
};

/** Bolagen vars siffror medlemskapen ger rätt till. Ren funktion. */
export const synligaBolag = (medlemskap: Pick<Medlemskap, "companyId" | "companyName" | "role" | "behorigheter">[]): SynligtBolag[] =>
  medlemskap.filter((m) => !arKlubbsparr(m.role) && m.behorigheter.includes("rapporter")).map((m) => ({ id: m.companyId, namn: m.companyName, belopp: m.behorigheter.includes("priser") }));

function rapport(vem: Behorig, medlemskap: Medlemskap[] | null, onskat: string | undefined): Rapport {
  const alla = medlemskap ? synligaBolag(medlemskap) : [];
  const eget = alla.find((b) => b.id === vem.companyId) ?? { id: vem.companyId, namn: vem.companyId === CRAFT ? "Craft" : vem.companyId, belopp: far(vem, "priser") };
  const bolagen = [eget, ...alla.filter((b) => b.id !== eget.id)];
  const bolag = bolagen.find((b) => b.id === onskat) ?? eget;
  return { vem, bolag, bolagen, eget: bolag.id === eget.id };
}

/** För sidorna under Översikt: den som får se rapporter, och bolaget i adressen om personen får se det. */
export async function kravRapport(till: string, bolag?: string): Promise<Rapport> {
  const vem = await behorigPersonal("rapporter", till);
  return rapport(vem, (await inloggad())?.memberships ?? null, bolag);
}

/** För routes: som `kravRapport`, eller svaret att lämna. */
export async function rapportFran(req: Request, bolag?: string): Promise<Rapport | Response> {
  const vem = await behorigFran(req, "rapporter");
  if (!vem) return new Response("Logga in med behörighet att se rapporter.", { status: 401 });
  if (arKlubbsparr(vem.roll)) return new Response("Översikten gäller hela bolaget. Ditt konto når bara dina klubbar.", { status: 403 });
  return rapport(vem, (await inloggningFran(req))?.memberships ?? null, bolag);
}
