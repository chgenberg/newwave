/** Beloppen i en beställning som text. En summa där något pris saknas visas aldrig som om den vore hela summan. */
export const kr = (n: number) => `${Math.round(n).toLocaleString("sv-SE")} kr`;

/** Ett à-pris, med ören när det har sådana. */
export const krPris = (n: number) => `${n.toLocaleString("sv-SE", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })} kr`;

export const PRIS_SAKNAS = "Sätts av New Wave";

export function beloppen(netto: number, moms: number, prisSaknas: boolean): { netto: string; moms: string; totalt: string } {
  if (!prisSaknas) return { netto: kr(netto), moms: kr(moms), totalt: kr(netto + moms) };
  return { netto: netto > 0 ? `${kr(netto)} hittills` : "–", moms: "–", totalt: PRIS_SAKNAS };
}

/** I listan över beställningar. */
export const nettoText = (netto: number, prisSaknas: boolean) => (!prisSaknas ? kr(netto) : netto > 0 ? `från ${kr(netto)}` : "Pris saknas");
