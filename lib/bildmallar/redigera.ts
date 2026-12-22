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
  /** Bolagets egna produkt som ytan hör till; följer med oförändrad. */
  egen?: Yta["egen"];
};

const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
const pt = (p: Pt): Pt => [r4(p[0]), r4(p[1])];
const grad = (r: number) => (r * 180) / Math.PI;

/** Ytan som verktyget visar den. `W` och `H` är fotots bredd och höjd i pixlar. */
export function franMotor(y: Yta, W: number, H: number): Redigerad {
  const bas = { id: y.id, etikett: y.etikett, mask: y.mask ?? [], klipp: y.klipp ?? null, metod: y.metod, mork: y.mork, mjuk: y.mjuk, motiv: y.motiv, ...(y.egen ? { egen: y.egen } : {}), fill: 1, bend: 60, radie: 1.2, vinkel: 8 };
  if ("quad" in y.yta) return { ...bas, form: "plan", horn: y.yta.quad, fill: y.yta.fill ?? 1 };
  const { cx, cy, w, h, rz = 0, bend = 0, round } = y.yta;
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
  return round ? { ...bas, form: "rund", horn, radie: r4(round.r / (w / 2)), vinkel: round.e } : { ...bas, form: "bojd", horn, bend };
}

/** Verktygets yta som motorns. */
export function tillMotor(e: Redigerad, W: number, H: number): Yta {
  const q = e.horn;
  const px = (a: Pt, b: Pt) => Math.hypot((b[0] - a[0]) * W, (b[1] - a[1]) * H);
  let yta: Yta["yta"];
  if (e.form === "plan") yta = { quad: q.map(pt) as [Pt, Pt, Pt, Pt], ...(Math.abs(e.fill - 1) > 0.001 ? { fill: r4(e.fill) } : {}) };
  else {
    const cx = r4(q.reduce((s, p) => s + p[0], 0) / 4);
    const cy = r4(q.reduce((s, p) => s + p[1], 0) / 4);
    const w = r4(Math.max(0.005, (px(q[0], q[1]) + px(q[3], q[2])) / 2 / W));
    const h = r4(Math.max(0.005, (px(q[0], q[3]) + px(q[1], q[2])) / 2 / H));
    const rz = Math.round(grad(Math.atan2((q[1][1] - q[0][1]) * H, (q[1][0] - q[0][0]) * W)) * 10) / 10;
    yta =
      e.form === "rund"
        ? { cx, cy, w, h, round: { r: r4(Math.min(2, Math.max(0.01, (e.radie * w) / 2))), e: Math.max(-60, Math.min(60, e.vinkel)) } }
        : { cx, cy, w, h, bend: Math.max(0, Math.min(270, e.bend)), ...(Math.abs(rz) > 0.5 ? { rz } : {}) };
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
    ...(e.egen ? { egen: e.egen } : {}),
  };
}

/** En ny yta mitt på fotot, med ett id som inte finns i mallen. */
export function nyYta(finns: Redigerad[]): Redigerad {
  let n = finns.length + 1;
  while (finns.some((y) => y.id === `yta-${n}`)) n++;
  return {
    id: `yta-${n}`,
    etikett: `Yta ${n}`,
    form: "plan",
    horn: [
      [0.38, 0.32],
      [0.62, 0.32],
      [0.62, 0.5],
      [0.38, 0.5],
    ],
    fill: 1,
    bend: 60,
    radie: 1.2,
    vinkel: 8,
    mask: [],
    klipp: null,
    metod: "tryck",
    mork: false,
    mjuk: true,
    motiv: "wordmark",
  };
}
