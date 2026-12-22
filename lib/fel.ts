/**
 * Felens texter. Ett fel med en text som är skriven för användaren kastas som `VisaFel`. Allt annat kommer ur databasen,
 * bildbiblioteken eller en tjänst: det är på engelska, säger inget om vad man ska göra och kan berätta hur systemet är
 * byggt. Det loggas, och användaren får en fast text.
 */
export class VisaFel extends Error {}

export const NERE = "Det gick inte just nu. Försök igen.";

/** Texten att visa för felet: dess egen när den är vår, annars `reserv`, och då loggas felet under `var_`. `egna` är andra felklasser vars text också är vår. */
export function feltext(e: unknown, var_: string, reserv = NERE, ...egna: (abstract new (...a: never[]) => Error)[]): string {
  if (e instanceof Error && [VisaFel, ...egna].some((k) => e instanceof k)) return e.message;
  console.error(var_, e instanceof Error ? e.message : e);
  return reserv;
}
