/**
 * Vilka produkter som finns med i flödet just nu: bara New Waves blankplagg ur Merch API:et (de fjorton plaggen).
 *
 * Stickat (halsduken, som görs av stickeriet) och broderat (kepsen) är dolda – inte borttagna. Koden, katalogen,
 * stickeriets sida och redan skapade produkter finns kvar, men de går inte att välja i klubbkollektionen, läggs inte
 * till i shopparna, föreslås inte i säsongerna, följer inte med i den guidade demon och visas inte i wordmarkets
 * förhandsvisning. Halsduken kommer tillbaka: den går samma väg som de tryckta plaggen, genom API:et med tekniken
 * "Knit", men finns inte i New Waves sortiment än. Mössor är inte med i första versionen (Robin, 2 december 2026).
 *
 * `NEXT_PUBLIC_ANDRA_PRODUKTER=1` visar dem igen. Värdet läses både på servern och i webbläsaren, och bakas in när
 * sajten byggs – det ändras alltså med en ny byggning, inte under drift.
 *
 * Halsduken går också att visa per bolag, utan ny byggning: en administratör slår på den på sidan Bolaget
 * (lib/halsduk/lage.ts). Läget läses på servern och skickas in här (`lage`) och till webbläsarens komponenter; utan
 * läge gäller byggflaggan.
 */
export const BARA_API_PLAGG = process.env.NEXT_PUBLIC_ANDRA_PRODUKTER !== "1";

/** Bolagets läge i flödet, läst på servern (lib/halsduk/lage.ts). */
export type Flodeslage = { halsduk: boolean };

/** Är produkten dold i flödet? Stickat hör till stickeriet; allt annat som inte är ett plagg likaså. */
/** En egen produkt (lib/egna) har en administratör själv lagt in, och den är aldrig dold här – också en stickad halsduk. */
export const doldIFlodet = (p: { kind: string; source?: string }, lage?: Flodeslage) => BARA_API_PLAGG && p.kind !== "plagg" && p.source !== "egen" && !(lage?.halsduk && p.kind === "halsduk");

/**
 * Crafts dashboard visar bara klubbflödet: klubbkollektionen i sina sex steg och sidorna flödet själv leder till –
 * eget märke, utskicket till klubbarna och produkterna hos New Wave. Menyn till vänster, växlingen mellan ingångarna,
 * hjälpen och demoflödets hubb är dolda, och dashboardens startsida leder till klubbkollektionen. Det är det enda
 * New Wave och Craft ska ha till en början (Christopher, 2 december 2026).
 *
 * Inget är borttaget: de övriga sidorna finns kvar på sina adresser. `NEXT_PUBLIC_HELA_DASHBOARDEN=1` visar allt igen,
 * och kräver som den andra omkopplaren en ny byggning.
 */
export const BARA_KLUBBFLODET = process.env.NEXT_PUBLIC_HELA_DASHBOARDEN !== "1";
