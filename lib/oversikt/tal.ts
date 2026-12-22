/** Räkningen som både servern och webbläsaren använder, utan databasen. */

/** Förändringen mot perioden innan, som andel (0,25 = +25 %), eller null när det inte fanns något att jämföra med (inget sålt, eller fler returer än köp). */
export const forandring = (nu: number | null, fore: number | null) => (fore !== null && fore > 0 && nu !== null ? (nu - fore) / fore : null);
