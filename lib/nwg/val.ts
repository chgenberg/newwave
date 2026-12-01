import { nwgFarg, nwgMotorId, nwgZoner } from "./bas";
import { granskaZon } from "./granska";
import type { NwgZon } from "./types";

/**
 * Vilken yta trycket får på plagget i en viss färg. Snören och knappslå hänger olika på varje foto, så en yta som går
 * fri i en färg kan vara stoppad i en annan. Ytorna provas i ordning – mitt på bröstet, sedan vänster och höger bröst –
 * och den första som bildgranskaren inte stoppat i den färgen väljs. Beskeden sparas (lib/nwg/granska.ts), så
 * granskaren anropas en gång per plagg, färg och yta.
 *
 * Valet görs när klubbprodukten skapas och sparas i dess specifikation. Mockupen, 3D-vyn och filerna följer sedan
 * specifikationen, så att de alltid visar samma yta.
 */

const ORDNING = ["mitt", "vanster", "hoger"];
const val = new Map<string, Promise<{ zon: NwgZon; motorId: string; bytt: boolean } | null>>();

export function nwgValjZon(nr: string, hex: string): Promise<{ zon: NwgZon; motorId: string; bytt: boolean } | null> {
  const farg = nwgFarg(nr, hex);
  const kandidater = nwgZoner(nr)
    .filter((z) => ORDNING.includes(z.id))
    .sort((a, b) => ORDNING.indexOf(a.id) - ORDNING.indexOf(b.id));
  if (!farg || !kandidater.length) return Promise.resolve(null);
  const key = `${nr}|${farg.kod}|${kandidater.map((z) => `${z.id}:${z.x},${z.y},${z.w},${z.h}`).join("|")}`;
  let hit = val.get(key);
  if (!hit) {
    hit = (async () => {
      for (const zon of kandidater) {
        const g = await granskaZon(nr, farg.kod, zon).catch(() => null);
        if (g?.godkand !== false) return { zon, motorId: nwgMotorId(zon), bytt: zon !== kandidater[0] };
      }
      // Alla ytor är stoppade i färgen: huvudytan står kvar, och stilen får en anmärkning när den förbereds.
      return { zon: kandidater[0], motorId: nwgMotorId(kandidater[0]), bytt: false };
    })();
    val.set(key, hit);
    // Ett misslyckat val ska inte ligga kvar; ett lyckat gäller tills processen startar om eller ytorna ändras.
    hit.catch(() => val.delete(key));
  }
  return hit;
}
