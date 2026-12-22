import { projector, type SurfaceInput, surface } from "@/lib/newwave/printSurface";
import type { MotivDel } from "./motivdel";
import type { Metod, Pt, Yta } from "./motor";

/**
 * Verktygets form av en yta (app/newwave/craft/bildmallar/[id]): alltid fyra hörn att dra i, oavsett om ytan är plan
 * (hörnen i perspektiv), böjd (en yta som buktar, som kepsens front) eller rund (en flaska, en mugg). Ren kod utan
 * server, så att verktyget och testerna delar omvandlingen till och från motorns ytor (lib/bildmallar/motor.ts).
 */

export type Form = "plan" | "bojd" | "rund";
export type Redigerad = {
  id: string;
  etikett: string;
  form: Form;
  /** Övre vänster, övre höger, nedre höger, nedre vänster, i andelar av fotot. */
  horn: [Pt, Pt, Pt, Pt];
  /** Plan: hur stor del av ytan motivet täcker. */
  fill: number;
  /** Böjd: hur många grader av en cylinder ytan täcker. */
  bend: number;
  /** Rund: produktens radie som en multipel av ytans halva bredd, och hur mycket uppifrån kameran ser den (grader). */
  radie: number;
  vinkel: number;
  mask: Pt[][];
  klipp: Pt[] | null;
  metod: Metod;
  mork: boolean;
  mjuk: boolean;
  motiv: Yta["motiv"];
  /** Delarna i ett sammansatt motiv; saknas när ytan bär wordmarket eller märket. */
  delar?: MotivDel[];
  /** Följer med oförändrat: bolagets egna produkt, plaggets färg, ytans bredd i cm, produkten i en grupp, kameran i en närbild och ytans verkliga proportion. */
  egen?: Yta["egen"];
  fritt?: boolean;
  plagg?: string;
  cm?: number;
  lager?: Yta["lager"];
  avstand?: number;
  aspect?: number;
};

const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
const pt = (p: Pt): Pt => [r4(p[0]), r4(p[1])];
const grad = (r: number) => (r * 180) / Math.PI;

/** Det som följer med en yta genom verktyget. */
const medfoljer = (y: Pick<Yta, "egen" | "fritt" | "delar" | "plagg" | "cm" | "lager">) => ({ ...(y.egen ? { egen: y.egen } : {}), ...(y.fritt ? { fritt: true } : {}), ...(y.delar?.length ? { delar: y.delar } : {}), ...(y.plagg ? { plagg: y.plagg } : {}), ...(y.cm ? { cm: y.cm } : {}), ...(y.lager ? { lager: y.lager } : {}) });

/** Ytan som verktyget visar den. `W` och `H` är fotots bredd och höjd i pixlar. */
export function franMotor(y: Yta, W: number, H: number): Redigerad {
  const bas = { id: y.id, etikett: y.etikett, mask: y.mask ?? [], klipp: y.klipp ?? null, metod: y.metod, mork: y.mork, mjuk: y.mjuk, motiv: y.motiv, ...medfoljer(y), fill: 1, bend: 60, radie: 1.2, vinkel: 8 };
  if ("quad" in y.yta) return { ...bas, form: "plan", horn: y.yta.quad, fill: y.yta.fill ?? 1, ...(y.yta.aspect ? { aspect: y.yta.aspect } : {}) };
  const { cx, cy, w, h, rz = 0, bend = 0, round, avstand } = y.yta;
  const a = (rz * Math.PI) / 180;
  const horn = ([
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const).map(([sx, sy]) => {
    const [dx, dy] = [(sx * w * W) / 2, (sy * h * H) / 2];
    return pt([cx + (dx * Math.cos(a) - dy * Math.sin(a)) / W, cy + (dx * Math.sin(a) + dy * Math.cos(a)) / H]);
  }) as [Pt, Pt, Pt, Pt];
  const kamera = avstand ? { avstand } : {};
  return round ? { ...bas, ...kamera, form: "rund", horn, radie: r4(round.r / (w / 2)), vinkel: round.e } : { ...bas, ...kamera, form: "bojd", horn, bend };
}

/** Verktygets yta som motorns. */
export function tillMotor(e: Redigerad, W: number, H: number): Yta {
  const q = e.horn;
  const px = (a: Pt, b: Pt) => Math.hypot((b[0] - a[0]) * W, (b[1] - a[1]) * H);
  let yta: Yta["yta"];
  if (e.form === "plan") yta = { quad: q.map(pt) as [Pt, Pt, Pt, Pt], ...(Math.abs(e.fill - 1) > 0.001 ? { fill: r4(e.fill) } : {}), ...(e.aspect ? { aspect: e.aspect } : {}) };
  else {
    const cx = r4(q.reduce((s, p) => s + p[0], 0) / 4);
    const cy = r4(q.reduce((s, p) => s + p[1], 0) / 4);
    const w = r4(Math.max(0.005, (px(q[0], q[1]) + px(q[3], q[2])) / 2 / W));
    const h = r4(Math.max(0.005, (px(q[0], q[3]) + px(q[1], q[2])) / 2 / H));
    const rz = Math.round(grad(Math.atan2((q[1][1] - q[0][1]) * H, (q[1][0] - q[0][0]) * W)) * 10) / 10;
    yta =
      e.form === "rund"
        ? { cx, cy, w, h, round: { r: r4(Math.min(12, Math.max(0.01, (e.radie * w) / 2))), e: Math.max(-60, Math.min(60, e.vinkel)) } }
        : { cx, cy, w, h, bend: Math.max(0, Math.min(270, e.bend)), ...(Math.abs(rz) > 0.5 ? { rz } : {}) };
    if (e.avstand) yta = { ...yta, avstand: e.avstand };
  }
  return {
    id: e.id,
    etikett: e.etikett.trim() || "Yta",
    yta,
    ...(e.mask.length ? { mask: e.mask.map((m) => m.map(pt)) } : {}),
    ...(e.klipp?.length ? { klipp: e.klipp.map(pt) } : {}),
    metod: e.metod,
    mork: e.mork,
    mjuk: e.mjuk,
    motiv: e.motiv,
    ...medfoljer(e),
  };
}

/**
 * Var en punkt på motivet (0–1 i sidled och höjdled) hamnar på fotot, i andelar av det: samma avbildning som motorn
 * ritar med, så att ramen runt en del i verktyget ligger där delen ligger i bilden.
 */
export function avbildning(e: Redigerad, W: number, H: number): (u: number, v: number) => Pt {
  const y = tillMotor(e, W, H).yta;
  // Motorn räknar i en kvadrat med fotot i mitten.
  const S = Math.max(W, H);
  const [ox, oy] = [(S - W) / 2, (S - H) / 2];
  const in_ = (p: Pt): Pt => [(p[0] * W + ox) / S, (p[1] * H + oy) / S];
  let yta: SurfaceInput;
  if ("quad" in y) yta = { ...y, quad: y.quad.map(in_) as [Pt, Pt, Pt, Pt] };
  else {
    const [cx, cy] = in_([y.cx, y.cy]);
    yta = { ...y, cx, cy, w: (y.w * W) / S, h: (y.h * H) / S, ...(y.round ? { round: { r: (y.round.r * W) / S, e: y.round.e } } : {}), ...(y.avstand ? { avstand: y.avstand } : {}) };
  }
  const f = projector(surface(yta));
  return (u, v) => {
    const p = f(u, v);
    return [(p.x * S - ox) / W, (p.y * S - oy) / H];
  };
}

/** Motivets proportion på ytan, bredd genom höjd, som motorn räknar den: för delar som är vridna. */
export function motivkvot(e: Redigerad, W: number, H: number): number {
  const y = tillMotor(e, W, H).yta;
  const px = ([x, y]: Pt): Pt => [x * W, y * H];
  const s = surface("quad" in y ? { ...y, quad: y.quad.map(px) as [Pt, Pt, Pt, Pt] } : { cx: 0, cy: 0, w: y.w * W, h: y.h * H });
  return Math.max(0.05, Math.min(20, s.w / s.h));
}

/** Punkten på motivet som ligger under en punkt på fotot. Söks från `fran`; avbildningen är jämn, så några steg räcker. */
export function paMotivet(f: (u: number, v: number) => Pt, p: Pt, fran: Pt = [0.5, 0.5]): Pt {
  let [u, v] = fran;
  for (let i = 0; i < 12; i++) {
    const [x, y] = f(u, v);
    const [ex, ey] = [p[0] - x, p[1] - y];
    if (Math.abs(ex) + Math.abs(ey) < 1e-5) break;
    const d = 1e-3;
    const [ux, uy] = f(u + d, v);
    const [vx, vy] = f(u, v + d);
    const [a, b, c, e] = [(ux - x) / d, (vx - x) / d, (uy - y) / d, (vy - y) / d];
    const det = a * e - b * c;
    if (Math.abs(det) < 1e-9) break;
    u = Math.max(-1, Math.min(2, u + (e * ex - b * ey) / det));
    v = Math.max(-1, Math.min(2, v + (a * ey - c * ex) / det));
  }
  return [u, v];
}

/** En ny yta mitt på fotot, med ett id som inte finns i mallen. I en grupp hör den till samma produkt som `som`. */
export function nyYta(finns: Redigerad[], som?: Redigerad): Redigerad {
  let n = finns.length + 1;
  while (finns.some((y) => y.id === `yta-${n}`)) n++;
  const lager = som?.lager;
  const mitt: Pt[] = [[0.38, 0.32], [0.62, 0.32], [0.62, 0.5], [0.38, 0.5]];
  return {
    ...(lager ? { lager, ...(som.plagg ? { plagg: som.plagg } : {}) } : {}),
    id: `yta-${n}`,
    etikett: `Yta ${n}`,
    fritt: true,
    form: "plan",
    // Strax under den valda ytan på samma produkt, annars mitt på fotot.
    horn: (lager ? som.horn.map((p): Pt => [p[0], r4(p[1] + 0.06)]) : mitt) as [Pt, Pt, Pt, Pt],
    fill: 1,
    bend: 60,
    radie: 1.2,
    vinkel: 8,
    mask: [],
    klipp: null,
    metod: "tryck",
    mork: lager ? som.mork : false,
    mjuk: true,
    motiv: "wordmark",
  };
}
