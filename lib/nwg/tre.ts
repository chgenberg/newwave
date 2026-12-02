import { readSpec } from "@/lib/poc/build";
import { baseById } from "@/lib/poc/catalog";
import type { ClubProduct } from "@/lib/poc/types";
import { isNwgBase, nwgHinder, nwgNr, nwgOverst, nwgRek, nwgZon, nwgZoner } from "./bas";
import type { Vinkel } from "./types";

/** Det 3D-vyn behöver för en klubbprodukt på ett av New Waves blankplagg: modellen, plaggets färg och trycket i sin yta. */
export type Tre = {
  modell: string;
  farg: string;
  vy: Vinkel;
  tryck: { url: string; zon: { vy: Vinkel; x: number; y: number; w: number; h: number }; overst: boolean }[];
  /** Plaggets alla tillåtna ytor och hindren, för den som vill se dem. */
  zoner: { vy: Vinkel; x: number; y: number; w: number; h: number }[];
  hinder: { x: number; y: number; w: number; h: number }[];
};

export const tryckUrl = (clubProductId: string) => `/api/v1/nwg/tryck/${encodeURIComponent(clubProductId)}.png`;

/**
 * 3D-vyn för klubbprodukten, eller null när plagget inte är ett av New Waves eller saknar modell. Trycket läggs i samma
 * yta som mockupen och tryckfilen (`nwgZon`): så stort som ytan tillåter, överst i ytan mitt på bröstet.
 */
export function nwgTre(p: Pick<ClubProduct, "id" | "kind" | "spec">): Tre | null {
  return p.kind === "plagg" ? nwgTreSpec(p.spec, tryckUrl(p.id)) : null;
}

/** Tryckets bild för en produkt som inte är sparad än: specifikationen följer med i adressen (förhandsvisningen). */
export const tryckUrlSpec = (spec: Record<string, unknown>) => `/api/v1/nwg/tryck/forhandsvisning.png?spec=${Buffer.from(JSON.stringify(spec)).toString("base64url")}`;

/** 3D-vyn ur en specifikation och adressen till tryckets bild – för sparade produkter och för förhandsvisningen. */
export function nwgTreSpec(raw: Record<string, unknown>, url: string): Tre | null {
  const spec = readSpec(raw);
  if (!spec || spec.kind !== "plagg") return null;
  const base = baseById(spec.product.baseId);
  if (!base || !isNwgBase(base) || !base.model) return null;
  const nr = nwgNr(base.id);
  const z = nwgZon(nr, spec.print.zone);
  if (!z) return null;
  const ruta = ({ vy, x, y, w, h }: { vy: Vinkel; x: number; y: number; w: number; h: number }) => ({ vy, x, y, w, h });
  return {
    modell: base.model,
    farg: spec.product.garment,
    vy: z.vy,
    tryck: [{ url, zon: ruta(z), overst: nwgOverst(z) }],
    zoner: nwgZoner(nr).filter((x) => !nwgRek(x.id)).map(ruta),
    hinder: nwgHinder(nr).map(({ x, y, w, h }) => ({ x, y, w, h })),
  };
}
