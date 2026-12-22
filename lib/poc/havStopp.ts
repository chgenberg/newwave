import { z } from "zod";
import { readSpec } from "./build";
import type { ClubProductDraft } from "./store";

/**
 * Bildgranskarens stopp hävda av en person (leverantörssvaret 2.2, 5.5.3). Granskningen gäller plagget i en färg och en
 * yta, så hävningen gör det också: bara stoppen som personen såg hävs, för alla klubbar som får samma plagg, färg och yta.
 * New Waves egna regler (`regel`) hävs aldrig: där går det inte att trycka. En egen produkt (lib/egna) stoppas för
 * klubbens eget motiv, och hävs därför bara för klubben som personen såg.
 */
export const HavStoppSchema = z.object({
  motivering: z.string().trim().min(5).max(300),
  stopp: z
    .array(z.object({ sku: z.string().max(40), farg: z.string().regex(/^#[0-9A-Fa-f]{6}$/), yta: z.string().max(80), klubb: z.string().max(80).optional() }))
    .min(1)
    .max(400),
});
export type HavStopp = z.infer<typeof HavStoppSchema>;

const nyckel = (sku: string, farg: string, yta: string, klubb = "") => `${sku}|${farg.toLowerCase()}|${yta}|${klubb}`;

export function havStopp<T extends ClubProductDraft>(utkast: T[], hav: HavStopp, av: string, at = new Date().toISOString()): { utkast: T[]; havda: number } {
  const sedda = new Set(hav.stopp.map((s) => nyckel(s.sku, s.farg, s.yta, s.klubb)));
  let havda = 0;
  const ut = utkast.map((d) => {
    const s = readSpec(d.spec);
    if (s?.kind !== "plagg" || s.review?.besked !== "stoppad" || s.review.regel || !sedda.has(nyckel(d.sku, s.product.garment, s.review.yta, s.review.egen ? d.clubId : ""))) return d;
    havda++;
    return { ...d, spec: { ...s, review: { ...s.review, havd: { av, at, motivering: hav.motivering } } } };
  });
  return { utkast: ut, havda };
}
