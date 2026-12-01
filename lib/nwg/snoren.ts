import type { FrontLine } from "@/lib/newwave/inFront";
import raw from "./snoren.json";
import type { Ruta } from "./types";

/**
 * Hoodiernas snören, färg för färg. Ett tryck mitt på bröstet trycks med snörena undanlagda, och på fotot hänger de
 * ovanpå trycket – så ska bilden också se ut. Snörena hänger olika i varje färgs foto, så deras läge är uppletat i
 * vart och ett (verktyget `nwg-modeller/snoren.mjs`, som skriver `snoren.json` och blad att granska).
 *
 * Linjerna står i andelar av plaggets ruta framifrån, bredden i andelar av plaggets bredd. Finns inga linjer för en
 * färg får trycket inte ligga under snörena där: bildgranskaren stoppar då ytan som förut (lib/nwg/granska.ts).
 */
type Snore = { bredd: number; linje: [number, number][] };
const DATA = raw as unknown as Record<string, Record<string, Snore[]>>;

/** Snörena på plagget i färgen, eller null när de inte är uppletade. */
export const nwgSnoren = (nr: string, fargkod: string): Snore[] | null => {
  const hit = DATA[nr]?.[fargkod];
  return hit?.length ? hit : null;
};

/** Snörena som linjer i bildpunkter, i en bild där plagget har rutan `plagg` (andelar av bilden) och sidan `size`. */
export function snorenIBild(nr: string, fargkod: string, plagg: Ruta, size: number): FrontLine[] | null {
  const snoren = nwgSnoren(nr, fargkod);
  if (!snoren) return null;
  return snoren.map((s) => ({
    width: Math.max(2, s.bredd * plagg.w * size),
    line: s.linje.map(([x, y]): [number, number] => [(plagg.x + x * plagg.w) * size, (plagg.y + y * plagg.h) * size]),
  }));
}
