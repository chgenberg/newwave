import type { Leverans } from "./order";

/**
 * Kontrollen av leveransuppgifterna i en beställning, samma i formuläret och på servern. Ren kod utan databas.
 * Mottagaren, adressen, postnumret och orten krävs; telefon och e-post är frivilliga men ska stämma när de finns.
 */
export type LeveransFel = Partial<Record<keyof Leverans, string>>;

const BOKSTAV = /\p{L}/u;
export const POSTNR = /^\d{3}\s?\d{2}$/;
const EPOST = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;.]{2,}$/;

export function leveransFel(l: Partial<Leverans>): LeveransFel {
  const v = (k: keyof Leverans) => (l[k] ?? "").trim();
  const fel: LeveransFel = {};
  if (!v("namn")) fel.namn = "Ange mottagaren.";
  else if (!BOKSTAV.test(v("namn"))) fel.namn = "Ange mottagarens namn.";
  if (!v("adress")) fel.adress = "Ange adressen.";
  else if (!BOKSTAV.test(v("adress"))) fel.adress = "Ange gata och nummer, eller box.";
  if (!v("postnr")) fel.postnr = "Ange postnumret.";
  else if (!POSTNR.test(v("postnr"))) fel.postnr = "Postnumret har fem siffror.";
  if (!v("ort")) fel.ort = "Ange orten.";
  else if (!BOKSTAV.test(v("ort")) || /\d/.test(v("ort"))) fel.ort = "Ange ortens namn.";
  if (v("kontakt") && !BOKSTAV.test(v("kontakt"))) fel.kontakt = "Ange kontaktpersonens namn.";
  if (v("telefon") && (!/^\+?[\d\s()/-]+$/.test(v("telefon")) || !(v("telefon").replace(/\D/g, "").length >= 7 && v("telefon").replace(/\D/g, "").length <= 15))) fel.telefon = "Telefonnumret stämmer inte.";
  if (v("epost") && !EPOST.test(v("epost"))) fel.epost = "E-postadressen stämmer inte.";
  return fel;
}
