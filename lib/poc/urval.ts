/**
 * Vilka produkter som finns med i flödet just nu: bara New Waves blankplagg ur Merch API:et (de fjorton plaggen).
 *
 * Stickat (halsduken, som görs av stickeriet) och broderat (kepsen) är dolda – inte borttagna. Koden, katalogen,
 * stickeriets sida och redan skapade produkter finns kvar, men de går inte att välja i klubbkollektionen, läggs inte
 * till i shopparna, föreslås inte i säsongerna, följer inte med i den guidade demon och visas inte i ordmärkets
 * förhandsvisning. Halsduken kommer tillbaka: den går samma väg som de tryckta plaggen, genom API:et med tekniken
 * "Knit", men finns inte i New Waves sortiment än. Mössor är inte med i första versionen (Robin, 2 december 2026).
 *
 * `NEXT_PUBLIC_ANDRA_PRODUKTER=1` visar dem igen. Värdet läses både på servern och i webbläsaren, och bakas in när
 * sajten byggs – det ändras alltså med en ny byggning, inte under drift.
 */
export const BARA_API_PLAGG = process.env.NEXT_PUBLIC_ANDRA_PRODUKTER !== "1";

/** Är produkten dold i flödet? Stickat hör till stickeriet; allt annat som inte är ett plagg likaså. */
export const doldIFlodet = (p: { kind: string }) => BARA_API_PLAGG && p.kind !== "plagg";
