import { z } from "zod";

/**
 * Justeringen av ett tryck på en klubbprodukt (krav 3.3): storleken och platsen inom plaggets godkända yta. Ren data
 * utan server, så att gränssnittet, mockuperna och tryckfilerna läser samma sak.
 *
 * - `skala`: andelen av det största trycket som ryms i ytan, 0,3–1.
 * - `x`, `y`: var i ytans fria utrymme trycket ligger, −1 (vänster, överst) till 1 (höger, nederst); 0 är mitten.
 *   Trycket kan därför aldrig hamna utanför ytan som New Wave godkänt.
 *
 * Utan justering ligger trycket som förut: så stort som ytan tillåter, centrerat i sidled, överst i bröstytorna.
 */
export type Justering = { skala?: number; x?: number; y?: number };

export const JusteringSchema = z.object({
  skala: z.number().min(0.3).max(1).optional(),
  x: z.number().min(-1).max(1).optional(),
  y: z.number().min(-1).max(1).optional(),
});

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Justeringen utan det som är som förut; null när inget är ändrat. */
export function rensaJustering(j: Justering | null | undefined): Justering | null {
  if (!j) return null;
  const ut: Justering = {};
  if (j.skala !== undefined && Math.abs(j.skala - 1) > 0.004) ut.skala = r2(Math.max(0.3, Math.min(1, j.skala)));
  if (j.x !== undefined && Math.abs(j.x) > 0.004) ut.x = r2(Math.max(-1, Math.min(1, j.x)));
  if (j.y !== undefined) ut.y = r2(Math.max(-1, Math.min(1, j.y)));
  return Object.keys(ut).length ? ut : null;
}

/** Som parameter i en adress: `0.8,0.25,-1` (tomt fält = som förut). */
export const justeringParam = (j: Justering | null | undefined) => (j ? [j.skala ?? "", j.x ?? "", j.y ?? ""].join(",") : "");

export function lasJusteringParam(v: string | null | undefined): Justering | null {
  if (!v || v.length > 40) return null;
  const [s, x, y] = v.split(",").map((t) => (t === "" ? undefined : Number(t)));
  const r = JusteringSchema.safeParse({ skala: s, x, y });
  return r.success ? rensaJustering(r.data) : null;
}
