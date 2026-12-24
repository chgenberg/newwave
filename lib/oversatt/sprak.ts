/**
 * Gränssnittets språk: svenska, norska (bokmål), danska och tyska. Valet ligger i en cookie som sätts av servern
 * (app/oversatt/byt). Utan cookie är allt på svenska, precis som innan språken fanns.
 *
 * Det som går ut till klubbarna (mejl, inlägg, material) har sitt eget språk efter klubbens land: lib/sprak.ts.
 */
export const GRANSSNITT = ["sv", "nb", "da", "de"] as const;
export type Granssnitt = (typeof GRANSSNITT)[number];

export const SPRAK_KAKA = "nw-sprak";
export const SPRAK_MAX_AGE = 60 * 60 * 24 * 365;

/** Varje språk heter sitt eget namn i listan. */
export const SPRAK_NAMN: Record<Granssnitt, string> = { sv: "Svenska", nb: "Norsk", da: "Dansk", de: "Deutsch" };

export const lasSprak = (v: string | null | undefined): Granssnitt => (GRANSSNITT.includes(v as Granssnitt) ? (v as Granssnitt) : "sv");
