/**
 * Kundens egna text på halsdukens baksida: ett årtal, en hälsning eller två korta rader (New Waves krav U2 12.1). Ren
 * fil som servern och webbläsaren läser. Hur lång texten får vara bestäms av stickeriets kontroll (lib/poc/personlig.ts),
 * inte här: texten krymper tills den ryms, och blir bokstäverna för små för maskorna säger kontrollen nej.
 */

/** Halsdukens baksida har två rader. */
export const TEXT_RADER = 2;
/** Skydd mot missbruk, långt över det som går att sticka. */
export const TEXT_TAK = 80;

/** Texten som den stickas: versaler, högst två rader med radbrytning emellan. Eller felet att visa. */
export function rensaText(v: unknown): { text: string } | { fel: string } {
  const rader = String(v ?? "")
    .normalize("NFC")
    .toLocaleUpperCase("sv-SE")
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”„]/g, '"')
    .split(/\r\n|\r|\n/)
    .map((r) => r.replace(/[\s\u00A0]+/g, " ").trim())
    .filter(Boolean);
  if (!rader.length) return { fel: "Skriv en text." };
  if (rader.length > TEXT_RADER) return { fel: "Högst två rader." };
  if (rader.some((r) => [...r].length > TEXT_TAK)) return { fel: "Texten är för lång." };
  if (rader.some((r) => /\p{C}/u.test(r))) return { fel: "Texten har tecken som inte går att sticka." };
  return { text: rader.join("\n") };
}

/** Texten på en rad, för listor och ordersidor. */
export const textPaRad = (t: string) => t.split("\n").join(" / ");
