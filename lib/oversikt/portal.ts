import { type Insyn, ordrarFran } from "@/lib/b2b/insyn";
import { type Behorig, far } from "@/lib/konto/atkomst";
import { type DashFilter, klubbnamn } from "./dashboard";
import { type Filter, filterText, filtretsPeriod } from "./filter";

/**
 * Försäljningen i portalen (krav U2 13.4): samma siffror som översikten, men bara för personens egna klubbar och de
 * beställningar personen får se (lib/b2b/insyn.ts). Säljaren behöver rättigheten att se rapporter. Klubben och
 * partnern ser alltid sina egna, precis som sina ordrar. Beloppen följer rättigheten Se priser.
 */
export const serForsaljning = (v: Pick<Behorig, "roll" | "behorigheter">) => v.roll === "klubb" || v.roll === "partner" || far(v, "rapporter");

/** Urvalet för frågorna: perioden, och en klubb när den är vald. Klubbarna begränsas av insynen i varje fråga. */
export const portalurval = (v: Pick<Behorig, "companyId" | "behorigheter">, insyn: Insyn | undefined, f: Pick<Filter, "period" | "fran" | "till">, klubb?: string): DashFilter => ({
  bolag: v.companyId,
  period: filtretsPeriod({ ...f, klubbar: [] }),
  klubbar: klubb ? [klubb] : undefined,
  insyn,
  belopp: far(v, "priser"),
});

/** Får personen se klubben? Personalen når bolagets alla. */
export const narKlubben = (insyn: Insyn | undefined, klubb: string) => !insyn || insyn.klubbar.includes(klubb);

/** För Excel i portalen: urvalet och rubriken, eller svaret att lämna. */
export async function portalfil(req: Request, f: Filter): Promise<{ urval: DashFilter; rubrik: string } | Response> {
  const vem = await ordrarFran(req);
  if (!vem || !serForsaljning(vem.v)) return new Response("Logga in med behörighet att se försäljningen.", { status: vem ? 403 : 401 });
  const klubb = f.klubbar[0];
  if (klubb && !narKlubben(vem.insyn, klubb)) return new Response("Klubben finns inte bland dina.", { status: 404 });
  const rubrik = filterText({ period: f.period, fran: f.fran, till: f.till, klubbar: klubb ? [klubb] : [] }, { klubbar: await klubbnamn(klubb ? [klubb] : [], vem.v.companyId) });
  return { urval: portalurval(vem.v, vem.insyn, f, klubb), rubrik };
}
