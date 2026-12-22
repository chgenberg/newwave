/** Förslagens typer och namn, utan serverkod, så att klientdelarna kan läsa dem. */
export const KUNDTYPER = ["klubb", "forening", "foretag", "event"] as const;
export type Kundtyp = (typeof KUNDTYPER)[number];
export const KUNDTYP_NAMN: Record<Kundtyp, string> = { klubb: "Klubb", forening: "Förening", foretag: "Företag", event: "Event" };
export const isKundtyp = (v: unknown): v is Kundtyp => KUNDTYPER.includes(v as Kundtyp);

/** Kundens svar på ett förslag, och på en produkt i det. */
export const SVAR = ["gillar", "andra"] as const;
export type Svar = (typeof SVAR)[number];
export const isSvar = (v: unknown): v is Svar => SVAR.includes(v as Svar);
export const SVAR_NAMN: Record<Svar, string> = { gillar: "Gillar", andra: "Vill ändra" };
export type Varusvar = { id: string; titel: string; svar?: Svar; kommentar: string };
export type Kundsvar = { id: string; svar: Svar; kommentar: string; varor: Varusvar[]; sedd: boolean; at: string };
