import { aiSparat } from "@/lib/ai/sammanhang";
import { TEXT_MODEL } from "@/lib/openai";
import { YTVAL, type Ytval } from "@/lib/egna/typer";
import { iBild, nwgFarg, nwgMotorId, nwgZoner } from "./bas";
import { granskarenPa, granskaZon } from "./granska";
import { sortimentStamp } from "./sortiment";
import type { NwgZon } from "./types";
import { motYtor } from "./ytor";

/**
 * Vilken yta trycket får på plagget i en viss färg – och bildgranskarens besked om den, innan något skapas.
 *
 * Snören och knappslå hänger olika på varje foto, så en yta som går fri i en färg kan vara stoppad i en annan. Ytorna
 * provas i ordning och den första som bildgranskaren godkänt i just den färgen väljs. Beskeden sparas
 * (lib/nwg/granska.ts), så granskaren anropas en gång per plagg, färg och yta.
 *
 * Före bildgranskaren kontrolleras ytan mot New Waves egna ytor i färgens foto (lib/nwg/ytor.ts): den får inte ligga
 * över något New Wave märkt som ej tryckbart, och ska ligga innanför en gräns när fotot har en. Hela ytan
 * kontrolleras, som hos bildgranskaren – ligger ytan fri gör varje tryck i den det också.
 *
 * Valet görs när klubbprodukten skapas och sparas i dess specifikation tillsammans med beskedet. Mockupen, 3D-vyn och
 * filerna följer sedan specifikationen, så att de alltid visar samma yta. En produkt vars yta är stoppad eller inte
 * gick att granska skapas inte (`godkandaUtkast` i lib/poc/build.ts).
 */

/** Ytorna Craft kan välja för ett plagg: vårt förslag mitt på bröstet, eller New Waves egna ytor – vänster bröst, rygg och ärm. */
export const VALBARA_YTOR = ["mitt", "vanster", "rygg", "arm"] as const;
export type ValbarYta = (typeof VALBARA_YTOR)[number];

/** Ytan i plaggets data (lib/nwg/plagg.json) som varje val börjar med. Ärmen är vänster ärm. */
export const YTANS_ZON: Record<ValbarYta, string> = { mitt: "mitt", vanster: "vanster", rygg: "rygg", arm: "arm-v" };

/**
 * Valet som en tryckyta hör till (motorns namn, som det står i klubbproduktens specifikation): när en produkt görs om
 * börjar valet på samma sida av plagget, också när trycket hade flyttats till ytan bredvid. Ytan på en egen produkt
 * (lib/egna) är sitt eget val.
 */
export const valetForYta = (motorId: string): ValbarYta | Ytval => (YTVAL.test(motorId) ? (motorId as Ytval) : /^(?:vanster|hoger)/.test(motorId) ? "vanster" : /^rygg/.test(motorId) ? "rygg" : /^arm/.test(motorId) ? "arm" : "mitt");

/**
 * Vad som provas när den önskade ytan är stoppad: bröstet har en yta på andra sidan, ärmen likaså, ryggen har ingen
 * annan. Bröstmärket provas först i sin högre yta, sedan i New Waves egen lägre yta på samma sida ("-rek", se
 * lib/nwg/bas.ts), och först därefter på andra sidan – så att märket hellre sitter kvar på sin sida än flyttas.
 */
const ORDNING: Record<ValbarYta, string[]> = { mitt: ["mitt", "vanster", "vanster-rek", "hoger", "hoger-rek"], vanster: ["vanster", "vanster-rek", "hoger", "hoger-rek"], rygg: ["rygg"], arm: ["arm-v", "arm-h"] };
const FOTO: Record<string, string> = { fram: "framifrån", bak: "bakifrån", vanster: "från vänster sida", hoger: "från höger sida" };

/**
 * - "godkänd": bildgranskaren har godkänt den önskade ytan i färgen.
 * - "flyttad": den önskade ytan är stoppad i färgen, och trycket ligger i nästa yta som är godkänd.
 * - "stoppad": ingen av ytorna går fri i färgen. Produkten skapas inte.
 * - "ogranskad": granskaren gick inte att nå just nu. Produkten skapas inte förrän granskningen är gjord.
 * - "mått": granskaren är avstängd här (ingen modellnyckel); ytan är kontrollerad mot måtten och grundfotot.
 */
export type ZonBesked = "godkänd" | "flyttad" | "stoppad" | "ogranskad" | "mått";
export type ZonVal = { zon: NwgZon; motorId: string; bytt: boolean; besked: ZonBesked; skal?: string; /** Stoppad av New Waves egna regler (ytan går inte att trycka på, eller fotot saknas), inte av bildgranskaren: går inte att häva. */ regel?: boolean };

/** Valen i minnet. Utan bildgranskaren (den kan vara avstängd i ett bolag) gäller bara måtten: de står för sig, så att de aldrig ersätter en granskning. */
const val = new Map<string, Promise<ZonVal | null>>();
/** Valen ovan som bildgranskaren har gett besked om: de räknas som använda igen när de gäller en ny produkt (lib/ai/sammanhang.ts). */
const granskade = new Set<string>();

/** `bara`: ytan (motorns namn) som trycket redan ligger i, när en produkt görs om. Bara den provas, så att trycket inte flyttas. */
export function nwgValjZon(nr: string, hex: string, onskad: ValbarYta = "mitt", bara?: string): Promise<ZonVal | null> {
  const farg = nwgFarg(nr, hex);
  const ordning = ORDNING[onskad] ?? ORDNING.mitt;
  const forra = bara ? nwgZoner(nr).filter((z) => nwgMotorId(z) === bara) : [];
  const kandidater = forra.length
    ? forra
    : nwgZoner(nr)
        .filter((z) => ordning.includes(z.id))
        .sort((a, b) => ordning.indexOf(a.id) - ordning.indexOf(b.id));
  if (!farg || !kandidater.length) return Promise.resolve(null);
  const key = `${granskarenPa() ? "" : "utan granskaren|"}${sortimentStamp()}|${nr}|${farg.kod}|${kandidater.map((z) => `${z.id}:${z.x},${z.y},${z.w},${z.h}`).join("|")}`;
  let hit = val.get(key);
  hit?.then(() => granskade.has(key) && aiSparat("granskning", TEXT_MODEL)).catch(() => {});
  if (!hit) {
    hit = (async (): Promise<ZonVal> => {
      const av = (zon: NwgZon, besked: ZonBesked, skal?: string): ZonVal => ({ zon, motorId: nwgMotorId(zon), bytt: zon !== kandidater[0], besked, ...(skal ? { skal } : {}) });
      let stopp = "";
      let regel = false;
      for (const zon of kandidater) {
        // Ytan visas och granskas i fotot från sin sida. Saknas det fotot i färgen (några färger har inte alla
        // vinklar) går ytan inte att använda där.
        const bild = farg.bilder[zon.vy];
        if (!bild) {
          regel ||= zon === kandidater[0];
          stopp ||= `Fotot ${FOTO[zon.vy] ?? "av ytan"} saknas för ${farg.namn}`;
          continue;
        }
        // New Waves egna ytor i färgens foto gäller först, och kostar inget modellanrop.
        const nej = motYtor(bild.ytor, iBild(zon, bild.ruta));
        if (nej.length) {
          regel ||= zon === kandidater[0];
          stopp ||= `Ytan ${zon.yta.toLowerCase()} ${nej.join(" och ")} i ${farg.namn}`;
          continue;
        }
        const g = await granskaZon(nr, farg.kod, zon).catch(() => null);
        if (g) granskade.add(key);
        // New Waves egen yta på den önskade sidan är fortfarande den önskade platsen: godkänd, med skälet till att
        // den högre ytan inte gick.
        if (g?.godkand) return av(zon, zon === kandidater[0] || zon.id === `${kandidater[0].id}-rek` ? "godkänd" : "flyttad", stopp || undefined);
        if (g) {
          stopp ||= g.motivering || `Ytan ${zon.yta.toLowerCase()} är stoppad i ${farg.namn}`;
          continue;
        }
        // Inget besked. Är granskaren avstängd gäller måtten och ytans granskning på grundfotot; annars väntar produkten.
        if (granskarenPa()) return av(zon, "ogranskad", "Bildgranskaren gick inte att nå");
        if (zon.granskad?.godkand !== false) return av(zon, "mått", stopp || undefined);
        stopp ||= zon.granskad?.motivering ?? "";
      }
      return { ...av(kandidater[0], "stoppad", stopp || undefined), ...(regel ? { regel } : {}) };
    })();
    val.set(key, hit);
    // Ett besked som saknas ska inte ligga kvar: nästa försök frågar granskaren igen. Övriga gäller tills processen
    // startar om eller ytorna ändras.
    hit.then((v) => v?.besked === "ogranskad" && val.delete(key)).catch(() => val.delete(key));
  }
  return hit;
}

/** Får produkten skapas med det här beskedet? */
export const beskedOk = (b: ZonBesked | undefined) => b === undefined || b === "godkänd" || b === "flyttad" || b === "mått";
