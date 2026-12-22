import type { Regel } from "./typer";

/**
 * Reglerna i mockupens adress. En publicerad produkt behåller reglerna den skapades med, så bilden av den måste ritas
 * med just dem: `r=0.3_2_8_0_120_120` är minsta linje, minsta text, antal färger, enfärgat, högsta bredd och höjd.
 */
export const regelParam = (r: Regel) => [r.minLinjeMm, r.minTextMm, r.maxFarger, r.enfargat ? 1 : 0, r.maxBreddMm, r.maxHojdMm].join("_");

export function lasRegelParam(v: string | null): Regel | undefined {
  if (!v || !/^\d{1,4}(?:\.\d{1,3})?(?:_\d{1,4}(?:\.\d{1,3})?){5}$/.test(v)) return undefined;
  const [minLinjeMm, minTextMm, maxFarger, en, maxBreddMm, maxHojdMm] = v.split("_").map(Number);
  if (maxBreddMm < 5 || maxHojdMm < 5 || maxFarger > 64) return undefined;
  return { minLinjeMm, minTextMm, maxFarger: Math.round(maxFarger), enfargat: en === 1, maxBreddMm, maxHojdMm };
}
