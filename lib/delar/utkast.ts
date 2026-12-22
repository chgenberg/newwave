import { z } from "zod";
import { clubProductDrafts, ColorChoices, type GarmentSpec, readSpec, VariantChoices, ZoneChoices } from "@/lib/poc/build";
import { SKU } from "@/lib/poc/catalog";
import type { Design } from "@/lib/poc/types";
import type { Delar } from "./regler";
import { type Dellage, delarnasLage } from "./tryck";

/** Klubbens plagg som ändringen visas och prövas på: samma val som förhandsvisningen har (app/api/v1/craft/preview). */
export const Plagget = z.object({
  klubb: z.string().regex(/^[a-z0-9-]{1,80}$/),
  sku: z.string().regex(SKU),
  /** Variantens nyckel, när klubben har egna texter. */
  variant: z.string().max(200).optional(),
  colors: ColorChoices.optional(),
  variants: VariantChoices.optional(),
  zones: ZoneChoices.optional(),
  klubbensTypsnitt: z.boolean().optional(),
});
export type Plagget = z.infer<typeof Plagget>;

/** Plagget som det skulle skapas med ändringarna (`delar` undefined = som designen är sparad), och tryckets delar på det. */
export async function delarnaPa(design: Design, p: Plagget, bolag: string, delar?: Delar | null): Promise<(Dellage & { mockupUrl: string; klubbnamn: string }) | null> {
  const drafts = await clubProductDrafts(design, [p.klubb], [p.sku], { colors: p.colors, variants: p.variants, zones: p.zones, klubbensTypsnitt: p.klubbensTypsnitt, bolag, ...(delar !== undefined ? { delar } : {}) });
  const d = drafts.find((x) => (x.variant ?? "") === (p.variant ?? "")) ?? drafts[0];
  const spec = d ? (readSpec(d.spec) as GarmentSpec | null) : null;
  if (!d || spec?.kind !== "plagg") return null;
  const lage = await delarnasLage(spec);
  return lage && { ...lage, mockupUrl: d.mockupUrl, klubbnamn: spec.club.name };
}
