import { kontoNyckel } from "@/lib/konto/kaka";
import { lasSignerad, signera } from "@/lib/konto/token";
import { SITE } from "@/lib/newwave/site";

/**
 * De signerade adresserna till klubbens material. Delningslänken visar det godkända materialet i 30 dagar. Bildlänken
 * ligger i nyhetsbrevet och ger bara märket och produkternas bilder, i ett år: brevet öppnas långt efter att det
 * skickats, av människor som aldrig är inloggade. Signeringen hålls isär från inloggningens kakor, och de två
 * adresserna från varandra, så att en länk aldrig kan användas som något annat.
 */
const nyckel = () => `${kontoNyckel()}:material`;
const DAG = 24 * 60 * 60 * 1000;
const DAGAR = 30;

/** Delningslänken till klubbens material: gäller i 30 dagar. */
export function delningslank(draftId: string, nu = Date.now()) {
  const token = signera(nyckel(), { m: draftId }, nu + DAGAR * DAG);
  return { url: `${SITE}/material/${token}`, token, utgar: new Date(nu + DAGAR * DAG).toISOString() };
}

/** Utkastets id ur en delningslänk, eller null om den är fel eller har gått ut. */
export function lasDelning(token: string, nu = Date.now()): string | null {
  const d = lasSignerad<{ m?: unknown }>(nyckel(), token, nu);
  return typeof d?.m === "string" ? d.m : null;
}

/** Nyckeln i nyhetsbrevets bildadresser. Samma hela månaden, så att brevet blir likadant varje gång det görs. */
export function bildlank(draftId: string, nu = Date.now()): string {
  const manad = new Date(nu);
  return signera(nyckel(), { b: draftId }, Date.UTC(manad.getUTCFullYear() + 1, manad.getUTCMonth() + 1, 1));
}

/** Utkastets id ur nyhetsbrevets bildadress, eller null. */
export function lasBildlank(token: string, nu = Date.now()): string | null {
  const d = lasSignerad<{ b?: unknown }>(nyckel(), token, nu);
  return typeof d?.b === "string" ? d.b : null;
}
