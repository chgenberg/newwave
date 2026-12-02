import type { NwgBildyta, Ruta } from "./types";

/**
 * New Waves ytor i ett produktfoto som regler för ett tryck (Robin, 2 december 2026): trycket får inte ligga över en
 * yta där det inte går att trycka (`nonPrintable`), och ska ligga innanför en gräns (`constrained`) när bilden har
 * en. En rekommenderad yta (`preffered`) är ett förslag och stoppar ingenting.
 *
 * Ytorna ritas in för hand per bild hos New Wave och kan skilja sig mellan färgerna på samma plagg, så kontrollen
 * görs mot fotot i just den färg och vinkel trycket hamnar i.
 */

/** Så mycket får en ruta sticka in över en kant utan att räknas, i andelar av bilden: avrundning, inte tryck. */
const MARGINAL = 0.002;

const over = (a: Ruta, b: Ruta) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > MARGINAL && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > MARGINAL;
const inom = (a: Ruta, b: Ruta) => a.x >= b.x - MARGINAL && a.y >= b.y - MARGINAL && a.x + a.w <= b.x + b.w + MARGINAL && a.y + a.h <= b.y + b.h + MARGINAL;
const noter = (ytor: NwgBildyta[]) => {
  const n = [...new Set(ytor.map((y) => y.not).filter(Boolean))];
  return n.length ? ` (${n.join(", ")})` : "";
};

/**
 * Det New Waves ytor i bilden har att invända mot rutan, en mening per regel – tom lista när rutan går fri. `ruta` och
 * ytorna är i andelar av samma bild. Finns flera gränser räcker det att rutan ligger innanför en av dem.
 */
export function motYtor(ytor: NwgBildyta[] | undefined, ruta: Ruta): string[] {
  if (!ytor?.length) return [];
  const problem: string[] = [];
  const ej = ytor.filter((y) => y.typ === "ejtryck" && over(ruta, y));
  if (ej.length) problem.push(`ligger över en yta där det inte går att trycka${noter(ej)}`);
  const granser = ytor.filter((y) => y.typ === "grans");
  if (granser.length && !granser.some((y) => inom(ruta, y))) problem.push(`går utanför ytan som New Wave satt som gräns för tryck${noter(granser)}`);
  return problem;
}
