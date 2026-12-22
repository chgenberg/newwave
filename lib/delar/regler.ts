import { z } from "zod";
import type { Layer, Template, TextSlot } from "@/lib/newwave/wordmark/schema";

/**
 * Ändringar av tryckets delar (New Waves krav U2 3.3): storleken, platsen, färgen, texten och om delen syns, för varje
 * textrad, klubbens märke och formerna i ett wordmark. Ändringarna ligger ovanpå mallen och ritas av samma motor
 * (lib/newwave/wordmark/render.ts): mallen själv, som andra designer också använder, rörs aldrig. En uppladdad fil har
 * två delar: motivet och klubbens märke. Ren fil utan databas, som både servern och gränssnittet läser.
 */

/** Klubbens färger som en del kan få, i mallens namn på dem. Hur de ser ut för klubben räknar servern ut. */
export const DELFARGER = ["primary", "secondary", "ink", "paper"] as const;
export type Delfarg = (typeof DELFARGER)[number];

export const SKALA = { min: 0.3, max: 2 } as const;
/** Flytten i dukens enheter: ett wordmark är 1000 brett. */
export const FLYTT = 400;
export const TEXT_MAX = 40;

const NYCKEL = /^[a-z0-9]{2,12}(-\d{1,2})?$/;
const DelSchema = z.object({
  /** 1 = som i mallen. */
  skala: z.number().min(SKALA.min).max(SKALA.max).optional(),
  x: z.number().min(-FLYTT).max(FLYTT).optional(),
  y: z.number().min(-FLYTT).max(FLYTT).optional(),
  farg: z.enum(DELFARGER).optional(),
  /** Egen text på raden i stället för klubbens. */
  text: z.string().max(TEXT_MAX).optional(),
  dold: z.boolean().optional(),
});
export type Del = z.infer<typeof DelSchema>;
const Uppsattning = z.record(z.string().regex(NYCKEL), DelSchema).refine((v) => Object.keys(v).length <= 24);
/** Delarna per nyckel (`name2`, `marke`, `form-2`). */
export type Uppsattning = z.infer<typeof Uppsattning>;
/** Wordmarket har en egen, enklare version för små tryck (bröstmärket): den ändras för sig. */
export const DelarSchema = z.object({ stor: Uppsattning.optional(), liten: Uppsattning.optional() });
export type Delar = z.infer<typeof DelarSchema>;

const tva = (n: number) => Math.round(n * 100) / 100;

/** Ändringarna utan det som är som i mallen; null när inget är ändrat. */
export function rensaDelar(d: Delar | null | undefined): Delar | null {
  const ut: Delar = {};
  for (const k of ["stor", "liten"] as const) {
    const rader = Object.entries(d?.[k] ?? {}).flatMap(([nyckel, v]): [string, Del][] => {
      const del: Del = {
        ...(v.skala !== undefined && Math.abs(v.skala - 1) > 0.004 ? { skala: tva(v.skala) } : {}),
        ...(v.x && Math.round(v.x) ? { x: Math.round(v.x) } : {}),
        ...(v.y && Math.round(v.y) ? { y: Math.round(v.y) } : {}),
        ...(v.farg ? { farg: v.farg } : {}),
        ...(v.text?.trim() ? { text: v.text.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, TEXT_MAX) } : {}),
        ...(v.dold ? { dold: true } : {}),
      };
      return Object.keys(del).length ? [[nyckel, del]] : [];
    });
    if (rader.length) ut[k] = Object.fromEntries(rader.sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  return ut.stor || ut.liten ? ut : null;
}

// ── Mallens delar ───────────────────────────────────────────────────────────

const SLAG = { icon: "marke", shape: "form", art: "grafik" } as const;

/** Nyckeln för varje lager i ordning: textfältets namn, `marke`, `form` eller `grafik`, med nummer från den andra. */
export function delnycklar(layers: readonly Layer[]): string[] {
  const antal = new Map<string, number>();
  return layers.map((l) => {
    const bas = l.kind === "text" ? l.slot : SLAG[l.kind];
    const n = (antal.get(bas) ?? 0) + 1;
    antal.set(bas, n);
    return n > 1 ? `${bas}-${n}` : bas;
  });
}

/** Rutan större eller mindre kring den punkt där innehållet är riktat, och flyttad. */
function ruta<T extends { x: number; y: number; w: number; h: number }>(b: T, d: Del, ax = 0.5, ay = 0.5): T {
  const s = d.skala ?? 1;
  return { ...b, x: b.x + b.w * ax * (1 - s) + (d.x ?? 0), y: b.y + b.h * ay * (1 - s) + (d.y ?? 0), w: b.w * s, h: b.h * s };
}

function andrat(l: Layer, d: Del): Layer {
  const s = d.skala ?? 1;
  if (l.kind === "icon") return { ...l, box: ruta(l.box, d) };
  if (l.kind === "art") return { ...l, box: ruta(l.box, d) };
  if (l.kind === "shape") return { ...l, box: ruta(l.box, d), ...(d.farg ? { colors: [d.farg, ...l.colors.slice(1)] } : {}) };
  const ax = l.align === "left" ? 0 : l.align === "right" ? 1 : 0.5;
  const ay = l.valign === "top" ? 0 : l.valign === "bottom" ? 1 : 0.5;
  // En kontur i bokstävernas färg gör dem fetare och byter färg med dem. En kontur i en annan färg tar bokstävernas
  // gamla när de får dess färg, så att den fortfarande syns.
  const byt = <T extends { color: typeof l.color }>(o: T): T => (!d.farg ? o : o.color === l.color ? { ...o, color: d.farg } : o.color === d.farg ? { ...o, color: l.color } : o);
  const kontur = l.outline ? [l.outline].flat().map((o) => ({ ...byt(o), width: o.width * s })) : undefined;
  return {
    ...l,
    box: ruta(l.box, d, ax, ay),
    ...(d.farg ? { color: d.farg } : {}),
    ...(l.size ? { size: l.size * s } : {}),
    ...(kontur ? { outline: kontur } : {}),
    ...(l.shadow ? { shadow: { ...byt(l.shadow), dx: l.shadow.dx * s, dy: l.shadow.dy * s } } : {}),
  };
}

/** Mallen med ändringarna. Utan ändringar är den samma objekt som förut, och ritas exakt likadant. */
export function medDelar<T extends Pick<Template, "layers">>(mall: T, u: Uppsattning | undefined): T {
  if (!u || !Object.keys(u).length) return mall;
  const nycklar = delnycklar(mall.layers);
  const layers = mall.layers.flatMap((l, i) => {
    const d = u[nycklar[i]];
    return !d ? [l] : d.dold ? [] : [andrat(l, d)];
  });
  return { ...mall, layers };
}

/** Rader med klubbens egna uppgifter. De skrivs bara om för en klubb i taget: annars får alla klubbar samma namn. */
const KLUBBENS_RADER = new Set<string>(["name", "name1", "name2", "monogram", "est", "year", "jubilee", "span"] satisfies TextSlot[]);
export const klubbensRad = (nyckel: string) => KLUBBENS_RADER.has(nyckel.replace(/-\d+$/, ""));
/** Raderna i ändringen som inte går att skriva om för alla klubbar. */
export const textForEnKlubb = (d: Delar | null | undefined) => [d?.stor, d?.liten].flatMap((u) => Object.entries(u ?? {}).flatMap(([k, v]) => (v.text && klubbensRad(k) ? [k] : [])));

/** Radernas egna texter, till motorns textfält. */
export function delTexter(mall: Pick<Template, "layers">, u: Uppsattning | undefined): Partial<Record<TextSlot, string>> {
  const ut: Partial<Record<TextSlot, string>> = {};
  if (u) delnycklar(mall.layers).forEach((k, i) => {
    const l = mall.layers[i];
    if (l.kind === "text" && u[k]?.text) ut[l.slot] = u[k].text;
  });
  return ut;
}

// ── I en adress ─────────────────────────────────────────────────────────────

/** Som parameter: `name2_s120_x40_cprimary*marke_d~name1_s80` – den stora versionen före `~`, den lilla efter. */
const uppsattningParam = (u: Uppsattning | undefined) =>
  Object.entries(u ?? {})
    .map(([k, d]) => [k, d.skala !== undefined ? `s${Math.round(d.skala * 100)}` : "", d.x ? `x${d.x}` : "", d.y ? `y${d.y}` : "", d.farg ? `c${d.farg}` : "", d.dold ? "d" : "", d.text ? `t${encodeURIComponent(d.text).replace(/[_~*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}` : ""].filter(Boolean).join("_"))
    .join("*");
export const delarParam = (d: Delar | null | undefined): string => {
  const r = rensaDelar(d);
  return r ? `${uppsattningParam(r.stor)}${r.liten ? `~${uppsattningParam(r.liten)}` : ""}` : "";
};

export function lasDelarParam(v: string | null | undefined): Delar | undefined {
  if (!v || v.length > 4000) return undefined;
  const las = (s: string | undefined) => {
    const ut: Record<string, unknown> = {};
    for (const bit of (s ?? "").split("*").filter(Boolean)) {
      const [k, ...falt] = bit.split("_");
      const d: Record<string, unknown> = {};
      for (const f of falt) {
        const [t, rest] = [f[0], f.slice(1)];
        if (t === "s") d.skala = Number(rest) / 100;
        else if (t === "x" || t === "y") d[t] = Number(rest);
        else if (t === "c") d.farg = rest;
        else if (t === "d") d.dold = true;
        else if (t === "t") {
          try {
            d.text = decodeURIComponent(rest);
          } catch {
            return undefined;
          }
        }
      }
      ut[k] = d;
    }
    return ut;
  };
  const [stor, liten] = v.split("~");
  const p = DelarSchema.safeParse({ stor: las(stor), liten: las(liten) });
  return p.success ? (rensaDelar(p.data) ?? undefined) : undefined;
}
