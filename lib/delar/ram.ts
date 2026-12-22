import type { Rendered } from "@/lib/newwave/wordmark/render";
import type { Uppsattning } from "./regler";

/**
 * Motivet skärs alltid till det som syns och trycks så brett som ytan tillåter. Utan mallens ram skulle en rad som görs
 * mindre därför bli lika stor som förut, och allt annat större. Med ändrade delar ritas motivet därför i minst mallens
 * ram: det som inte är ändrat behåller sin storlek och sin plats på plagget. Döljs något skärs ramen i höjdled, så att
 * det som är kvar inte hamnar för lågt. Ramens tomma kanter är genomskinliga i alla filer.
 */
export function iMallensRam(nu: Rendered, mallen: Rendered, u: Uppsattning): Rendered {
  const [a, b] = [ruta(nu), ruta(mallen)];
  if (!a || !b) return nu;
  const dold = Object.values(u).some((d) => d.dold);
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x + a.w, b.x + b.w);
  const [y0, y1] = dold ? [a.y, a.y + a.h] : [Math.min(a.y, b.y), Math.max(a.y + a.h, b.y + b.h)];
  const [w, h] = [x1 - x0, y1 - y0];
  const tal = (n: number) => Math.round(n * 100) / 100;
  return {
    ...nu,
    svg: nu.svg.replace(ROT, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${tal(x0)} ${tal(y0)} ${tal(w)} ${tal(h)}" width="${tal(w)}" height="${tal(h)}">`),
    width: w,
    height: h,
    lager: nu.lager.map((l) => ({ ...l, x: l.x + a.x - x0, y: l.y + a.y - y0 })),
  };
}

const ROT = /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)" width="[^"]*" height="[^"]*">/;
function ruta(r: Rendered) {
  const m = ROT.exec(r.svg);
  return m ? { x: Number(m[1]), y: Number(m[2]), w: Number(m[3]), h: Number(m[4]) } : null;
}
