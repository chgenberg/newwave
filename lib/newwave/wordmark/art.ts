import { COLOR_SLOTS, type ColorSlot } from "./schema";

/**
 * Vektorgrafik från en importerad mall släpps bara igenom som enkla former med siffror i attributen och färger som
 * {primary} osv. Allt byggs om från grunden, så inget skript, ingen länk och ingen extern bild kan följa med.
 */

const TAGS = new Set(["g", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line"]);
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?(?:px)?$/i;
const PATH = /^[\d\s.,eE+\-MmLlHhVvCcSsQqTtAaZz]*$/;
const TRANSFORM = /^(?:\s*(?:matrix|translate|scale|rotate|skewX|skewY)\(\s*[\d\s.,eE+-]*\)\s*,?)*$/;
const PAINT = new RegExp(`^(?:none|\\{(?:${COLOR_SLOTS.join("|")})\\})$`);
const ATTRS: Record<string, RegExp> = {
  d: PATH,
  points: PATH,
  transform: TRANSFORM,
  fill: PAINT,
  stroke: PAINT,
  "fill-rule": /^(?:nonzero|evenodd)$/,
  "clip-rule": /^(?:nonzero|evenodd)$/,
  "stroke-linejoin": /^(?:miter|round|bevel)$/,
  "stroke-linecap": /^(?:butt|round|square)$/,
  ...Object.fromEntries(["x", "y", "width", "height", "cx", "cy", "r", "rx", "ry", "x1", "y1", "x2", "y2", "stroke-width", "opacity", "fill-opacity", "stroke-opacity", "stroke-miterlimit"].map((a) => [a, NUMBER])),
};
const MAX = 200_000;

/** Bygger om fragmentet med bara tillåtna element och attribut; null om något annat finns i det. */
export function sanitizeArt(svg: string): string | null {
  if (svg.length > MAX) return null;
  const out: string[] = [];
  const open: string[] = [];
  const re = /<\s*(\/?)\s*([a-zA-Z]+)((?:\s+[a-zA-Z:-]+\s*=\s*"[^"<>]*")*)\s*(\/?)\s*>/g;
  let last = 0;
  for (let m = re.exec(svg); m; m = re.exec(svg)) {
    if (svg.slice(last, m.index).trim()) return null;
    last = re.lastIndex;
    const [, closing, rawTag, attrs, self] = m;
    const tag = rawTag.toLowerCase();
    if (!TAGS.has(tag)) return null;
    if (closing) {
      if (open.pop() !== tag) return null;
      out.push(`</${tag}>`);
      continue;
    }
    const kept: string[] = [];
    for (const a of attrs.matchAll(/([a-zA-Z:-]+)\s*=\s*"([^"]*)"/g)) {
      const [name, value] = [a[1].toLowerCase(), a[2].trim()];
      const rule = ATTRS[name];
      if (!rule) continue;
      if (!rule.test(value)) return null;
      kept.push(`${name}="${value}"`);
    }
    out.push(`<${tag}${kept.length ? ` ${kept.join(" ")}` : ""}${self ? "/" : ""}>`);
    if (!self) open.push(tag);
  }
  if (svg.slice(last).trim() || open.length) return null;
  return out.join("");
}

/** Det renade fragmentet med klubbens färger på platshållarnas plats. */
export function cleanArt(svg: string, colors: Record<ColorSlot, string>) {
  const safe = sanitizeArt(svg);
  return safe ? safe.replace(/\{(primary|secondary|ink|paper|on)\}/g, (_, slot: ColorSlot) => colors[slot]) : null;
}

// --- Grafikens delar --------------------------------------------------------

type Matrix = [number, number, number, number, number, number];
const UNIT: Matrix = [1, 0, 0, 1, 0, 0];
const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/** En liggande linje i grafiken, så som den ritas om när den kortas: en fylld rektangel eller ett rakt streck. */
type Rule = { paint: string; stroke: number | null; y0: number; y1: number };
/**
 * En del av grafiken (ett element på översta nivån, med allt i det) och dess ruta i grafikens egna enheter.
 * `rule` finns när delen är en liggande linje som går att rita om kortare.
 */
export type ArtPart = { from: number; to: number; x0: number; y0: number; x1: number; y1: number; rule: Rule | null };

/** Så mycket längre än hög ska en linje vara för att räknas som en liggande linje. */
const RULE_LONG = 4;

function matrixOf(transform: string | undefined): Matrix | null {
  let m = UNIT;
  for (const f of (transform ?? "").matchAll(/([a-zA-Z]+)\(([^)]*)\)/g)) {
    const n = f[2].split(/[\s,]+/).filter(Boolean).map(Number);
    if (n.some((v) => !Number.isFinite(v))) return null;
    if (f[1] === "matrix" && n.length === 6) m = times(m, n as Matrix);
    else if (f[1] === "translate" && (n.length === 1 || n.length === 2)) m = times(m, [1, 0, 0, 1, n[0], n[1] ?? 0]);
    else if (f[1] === "scale" && (n.length === 1 || n.length === 2)) m = times(m, [n[0], 0, 0, n[1] ?? n[0], 0, 0]);
    else return null;
  }
  return m;
}

/** Punkterna i en bana med absoluta kommandon (kontrollpunkterna räknas med, så rutan blir aldrig för liten). */
function pathPoints(d: string): { points: [number, number][]; straight: boolean } | null {
  const points: [number, number][] = [];
  let straight = true;
  let [x, y] = [0, 0];
  for (const c of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const n = (c[2].match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const pairs = (per: number) => {
      if (!n.length || n.length % (per * 2)) return false;
      for (let i = 0; i < n.length; i += 2) points.push([(x = n[i]), (y = n[i + 1])]);
      return true;
    };
    if (c[1] === "M" || c[1] === "L") {
      if (!pairs(1)) return null;
    } else if (c[1] === "H") {
      if (!n.length) return null;
      for (const v of n) points.push([(x = v), y]);
    } else if (c[1] === "V") {
      if (!n.length) return null;
      for (const v of n) points.push([x, (y = v)]);
    } else if (c[1] === "C" || c[1] === "Q") {
      straight = false;
      if (!pairs(c[1] === "C" ? 3 : 2)) return null;
    } else if (c[1] !== "Z" && c[1] !== "z") return null;
  }
  return points.length ? { points, straight } : null;
}

/**
 * Delarna i ett grafikfragment, var och en med sin ruta – så att det går att se vad som står bredvid en text och vad
 * som bara delar lager med den. Null om något inte går att mäta säkert (bågar, relativa kommandon, vridna grupper);
 * då räknas hela lagret som ett stycke. En liggande linje – en fylld rektangel eller ett rakt streck, minst fyra
 * gånger så lång som hög och ensam i sin del – får `rule`, och kan ritas om kortare med `cutRules`.
 */
export function artParts(svg: string): ArtPart[] | null {
  const parts: ArtPart[] = [];
  const stack: Matrix[] = [];
  const re = /<\s*(\/?)\s*([a-zA-Z]+)((?:\s+[a-zA-Z:-]+\s*=\s*"[^"<>]*")*)\s*(\/?)\s*>/g;
  let part: (ArtPart & { shapes: number }) | null = null;
  const close = (to: number) => {
    if (!part) return;
    if (part.shapes !== 1) part.rule = null;
    if (Number.isFinite(part.x0)) parts.push({ from: part.from, to, x0: part.x0, y0: part.y0, x1: part.x1, y1: part.y1, rule: part.rule });
    part = null;
  };
  for (let m = re.exec(svg); m; m = re.exec(svg)) {
    const [, closing, rawTag, attrs, self] = m;
    const tag = rawTag.toLowerCase();
    if (closing) {
      stack.pop();
      if (!stack.length) close(re.lastIndex);
      continue;
    }
    const a: Record<string, string> = {};
    for (const p of attrs.matchAll(/([a-zA-Z:-]+)\s*=\s*"([^"]*)"/g)) a[p[1].toLowerCase()] = p[2].trim();
    const own = matrixOf(a.transform);
    if (!own) return null;
    const mx = times(stack.at(-1) ?? UNIT, own);
    if (!stack.length) part = { from: m.index, to: 0, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, rule: null, shapes: 0 };
    if (!self) stack.push(mx);
    if (tag !== "g" && part) {
      const num = (k: string) => (a[k] === undefined ? 0 : parseFloat(a[k]));
      let pts: [number, number][] | null = null;
      let box = false;
      let line = false;
      if (tag === "path") {
        const p = pathPoints(a.d ?? "");
        if (!p) return null;
        pts = p.points;
        const seen = [...new Set(pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`))];
        const [xs, ys] = [new Set(pts.map(([x]) => x.toFixed(2))), new Set(pts.map(([, y]) => y.toFixed(2)))];
        box = p.straight && seen.length === 4 && xs.size === 2 && ys.size === 2;
        line = p.straight && seen.length === 2 && ys.size === 1;
      } else if (tag === "rect") {
        pts = [[num("x"), num("y")], [num("x") + num("width"), num("y") + num("height")]];
        box = a.rx === undefined && a.ry === undefined;
      } else if (tag === "line") {
        pts = [[num("x1"), num("y1")], [num("x2"), num("y2")]];
        line = num("y1") === num("y2");
      } else if (tag === "circle" || tag === "ellipse") {
        const [rx, ry] = tag === "circle" ? [num("r"), num("r")] : [num("rx"), num("ry")];
        pts = [[num("cx") - rx, num("cy") - ry], [num("cx") + rx, num("cy") + ry]];
      } else if (tag === "polygon" || tag === "polyline") {
        const n = (a.points ?? "").split(/[\s,]+/).filter(Boolean).map(Number);
        if (n.length < 2 || n.length % 2 || n.some((v) => !Number.isFinite(v))) return null;
        pts = Array.from({ length: n.length / 2 }, (_, i) => [n[i * 2], n[i * 2 + 1]] as [number, number]);
      } else return null;
      const upright = Math.abs(mx[1]) < 1e-6 && Math.abs(mx[2]) < 1e-6;
      // En rektangel som vrids är inte längre en ruta med två hörn; då mäts alla fyra hörnen.
      if (!upright && (tag === "rect" || tag === "circle" || tag === "ellipse")) pts = [pts[0], [pts[1][0], pts[0][1]], pts[1], [pts[0][0], pts[1][1]]];
      const stroked = a.stroke !== undefined && a.stroke !== "none";
      const width = stroked ? (a["stroke-width"] === undefined ? 1 : parseFloat(a["stroke-width"])) * Math.max(Math.hypot(mx[0], mx[1]), Math.hypot(mx[2], mx[3])) : 0;
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [px, py] of pts) {
        const [x, y] = [mx[0] * px + mx[2] * py + mx[4], mx[1] * px + mx[3] * py + mx[5]];
        [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      }
      if (!Number.isFinite(x0 + y0 + x1 + y1)) return null;
      const filled = a.fill !== undefined && a.fill !== "none";
      part.shapes++;
      if (upright && box && filled && !stroked && x1 - x0 >= RULE_LONG * (y1 - y0) && y1 > y0) part.rule = { paint: a.fill, stroke: null, y0, y1 };
      else if (upright && line && stroked && width > 0 && x1 - x0 >= RULE_LONG * width) part.rule = { paint: a.stroke, stroke: width, y0: y0 - width / 2, y1: y0 + width / 2 };
      [part.x0, part.y0, part.x1, part.y1] = [Math.min(part.x0, x0 - (line ? 0 : width / 2)), Math.min(part.y0, y0 - width / 2), Math.max(part.x1, x1 + (line ? 0 : width / 2)), Math.max(part.y1, y1 + width / 2)];
    }
    if (self && !stack.length) close(re.lastIndex);
  }
  return stack.length ? null : parts;
}

/** Fragmentet med linjerna i `cuts` (delens nummer → ny början och nytt slut i grafikens enheter) ritade om kortare. */
export function cutRules(svg: string, parts: readonly ArtPart[], cuts: ReadonlyMap<number, readonly [number, number]>) {
  const r = (n: number) => Math.round(n * 100) / 100;
  let out = "";
  let at = 0;
  for (const [i, p] of parts.entries()) {
    const cut = cuts.get(i);
    if (!cut || !p.rule) continue;
    const [x0, x1] = cut;
    const { paint, stroke, y0, y1 } = p.rule;
    const drawn = stroke === null ? `<path d="M ${r(x0)} ${r(y0)} L ${r(x1)} ${r(y0)} L ${r(x1)} ${r(y1)} L ${r(x0)} ${r(y1)} Z" fill="${paint}"/>` : `<path d="M ${r(x0)} ${r((y0 + y1) / 2)} L ${r(x1)} ${r((y0 + y1) / 2)}" fill="none" stroke="${paint}" stroke-width="${r(stroke)}"/>`;
    out += svg.slice(at, p.from) + (x1 - x0 > 0.5 ? drawn : "");
    at = p.to;
  }
  return out + svg.slice(at);
}
