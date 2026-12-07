/**
 * Färger som de skrivs i klubbregistrets profil (`clubProfile.ts`): hex, `rgb(…)` eller tre tal. Ren räkning utan
 * server, så att registrets ruta och servern läser färgerna likadant.
 */

export type Rgb = { r: number; g: number; b: number };

export const hexToRgb = (hex: string): Rgb => ({ r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) });
export const rgbText = ({ r, g, b }: Rgb) => `rgb(${r}, ${g}, ${b})`;
const hex2 = (n: number) => n.toString(16).padStart(2, "0").toUpperCase();

/**
 * En färg som den skrivs: `#1A2B3C`, `1a2b3c`, `#abc`, `rgb(26, 43, 60)` eller `26, 43, 60`. Ger hex med versaler, eller
 * null när det inte är en färg.
 */
export function colorFrom(input: string): string | null {
  const s = input.trim();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s)?.[1];
  if (hex) return `#${(hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex).toUpperCase()}`;
  const nums = /^(?:rgb\s*\(\s*)?(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*\)?$/i.exec(s);
  if (!nums) return null;
  const [r, g, b] = nums.slice(1, 4).map(Number) as [number, number, number];
  return [r, g, b].every((n) => n <= 255) ? `#${hex2(r)}${hex2(g)}${hex2(b)}` : null;
}
