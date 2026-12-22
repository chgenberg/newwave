/**
 * Största filen med lagets lista eller garner. Den läses i en serveråtgärd, och Next släpper högst igenom 1 MB dit om
 * next.config.ts inte säger annat, med formuläret inräknat. Webbläsaren prövar storleken först: en större fil når aldrig
 * fram till servern, och då syns bara sidans fel.
 */
export const LISTFIL_MAX = 1_000_000;
export const LISTFIL_FOR_STOR = "Filen är för stor – max 1 MB.";
