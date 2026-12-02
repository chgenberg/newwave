import type { FrontLine } from "@/lib/newwave/inFront";
import foton from "./snoren-foton.json";
import raw from "./snoren.json";
import { nwgPlagg, sortiment } from "./sortiment";
import type { Ruta } from "./types";

/**
 * Hoodiernas snören, färg för färg. Ett tryck mitt på bröstet trycks med snörena undanlagda, och på fotot hänger de
 * ovanpå trycket – så ska bilden också se ut. Snörena hänger olika i varje färgs foto, så deras läge är uppletat i
 * vart och ett (verktyget `nwg-modeller/snoren.mjs`, som skriver `snoren.json`, `snoren-foton.json` och blad att
 * granska).
 *
 * Linjerna står i andelar av plaggets ruta framifrån, bredden i andelar av plaggets bredd. De gäller fotot de letades
 * upp i (`snoren-foton.json`): byter New Wave foto för en färg stämmer linjerna inte längre, och räknas då inte.
 * Finns inga giltiga linjer för en färg får trycket inte ligga under snörena där: bildgranskaren stoppar då ytan
 * (lib/nwg/granska.ts), och en produkt som redan har ytan får en anmärkning och laddas inte upp (lib/nwg/filer.ts).
 */
type Snore = { bredd: number; linje: [number, number][] };
const DATA = raw as unknown as Record<string, Record<string, Snore[]>>;
/** Adressen till fotot framifrån som snörena letades upp i, per plagg och färgkod. */
const FOTON = foton as unknown as Record<string, Record<string, string>>;

/** Snörena på plagget i färgen, eller null när de inte är uppletade – eller är uppletade i ett foto som New Wave har bytt. */
export const nwgSnoren = (nr: string, fargkod: string): Snore[] | null => {
  const hit = DATA[nr]?.[fargkod];
  if (!hit?.length) return null;
  const da = FOTON[nr]?.[fargkod];
  const nu = nwgPlagg(nr)?.farger.find((f) => f.kod === fargkod)?.bilder.fram?.url;
  return da && nu && da !== nu ? null : hit;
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

/**
 * Hoodiefärger i sortimentet vars snören behöver letas upp: färgen är ny, eller New Wave har bytt fotot sedan snörena
 * letades upp. En varning på svenska till synken, eller null när allt stämmer.
 */
export function snorenKoll(): string | null {
  const saknas: string[] = [];
  for (const p of sortiment()?.plagg ?? []) {
    if (!DATA[p.nr]) continue;
    for (const f of p.farger) if (f.bilder.fram && !nwgSnoren(p.nr, f.kod)) saknas.push(`${p.nr} ${f.namn}`);
  }
  if (!saknas.length) return null;
  return `Snörena behöver letas upp på nytt för ${saknas.length === 1 ? "ett hoodiefoto" : `${saknas.length} hoodiefoton`} (${saknas.slice(0, 6).join(", ")}${saknas.length > 6 ? " …" : ""}): fotot är nytt eller bytt. Tills dess stoppas brösttrycket i de färgerna. Kör nwg-modeller/snoren.mjs.`;
}
