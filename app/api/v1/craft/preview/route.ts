import { z } from "zod";
import { roleFromRequest } from "@/lib/poc/auth";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { variantLabel } from "@/components/poc/craft/variants";
import { nwgTreSpec, tryckUrlSpec } from "@/lib/nwg/tre";
import { clubProductDrafts, ColorChoices, type GarmentSpec, readSpec, VariantChoices, ZoneChoices } from "@/lib/poc/build";
import { catalogProduct } from "@/lib/poc/catalog";
import { getDesign } from "@/lib/poc/store";
import { andrasEgna } from "@/lib/egna/lager";
import { doldIFlodet } from "@/lib/poc/urval";
import type { Design } from "@/lib/poc/types";

const Body = z.object({
  /** En sparad design, eller ett wordmark som ännu inte sparats som design. */
  designId: z.string().max(40).optional(),
  template: z.string().regex(/^[a-z0-9-]{2,40}$/).optional(),
  clubIds: z.array(z.string().regex(/^[a-z0-9-]{1,80}$/)).min(1).max(48),
  skus: z.array(z.string().max(40)).min(1).max(20),
  colors: ColorChoices.optional(),
  /** Wordmarkets texter per klubb; varje variant blir en egen produkt (se VariantChoices i lib/poc/build.ts). */
  variants: VariantChoices.optional(),
  /** Tryckets plats per artikelnummer på New Waves blankplagg (se ZoneChoices i lib/poc/build.ts). */
  zones: ZoneChoices.optional(),
  /** Klubbens typsnitt ur klubbregistret i stället för wordmarkets, för klubbarna som har ett. */
  klubbensTypsnitt: z.boolean().optional(),
});

/**
 * Förhandsvisningen innan Craft publicerar: samma titlar, priser, plaggfärger och mockuper som publiceringen ger, för
 * några av klubbarna. Inget sparas. `color` är plaggets färg och hur den valdes, `note` varför halsduken inte bär
 * designen, `variant` och `label` variantens nyckel och texter ("AIK · Solna"). För New Waves blankplagg följer också
 * `review` (ytan trycket ligger i och bildgranskarens besked om den i plaggets färg – en produkt med beskedet
 * "stoppad" eller "ogranskad" skapas inte) och `tre` (det 3D-vyn behöver).
 */
export async function POST(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || (!parsed.data.designId && !parsed.data.template)) return Response.json({ error: "Välj en design, produkter och klubbar." }, { status: 400 });
  const { designId, template, skus, colors, variants, zones, klubbensTypsnitt } = parsed.data;
  // Bolaget ser bara sina klubbar.
  const clubIds = await tillatnaKlubbar(bolag, parsed.data.clubIds);
  if (!clubIds.length) return Response.json({ error: "Klubbarna hör inte till bolaget." }, { status: 403 });
  const design: Design | null = designId
    ? await getDesign(designId, bolag).catch(() => null)
    : { id: "forhandsvisning", name: "Förhandsvisning", source: { type: "ordmall", template: template! }, createdAt: new Date(0).toISOString() };
  if (!design) return Response.json({ error: "Designen finns inte." }, { status: 404 });
  // Stickat och broderat är dolt i flödet just nu (lib/poc/urval.ts) och visas inte heller i förhandsvisningen.
  // Ett annat bolags egna produkter (lib/egna) visas inte alls.
  const andras = new Set(andrasEgna(bolag));
  const synliga = skus.filter((sku) => !andras.has(sku) && !doldIFlodet(catalogProduct(sku) ?? { kind: "plagg" }));
  const drafts = await clubProductDrafts(design, clubIds, synliga, { colors, variants, zones, klubbensTypsnitt, bolag, forhandsvisning: true });
  return Response.json({
    items: drafts.map((d) => {
      const spec = readSpec(d.spec);
      const variant = spec?.kind === "halsduk" ? spec.variant : spec?.design.type === "ordmall" ? spec.design.variant : undefined;
      return {
        clubId: d.clubId,
        sku: d.sku,
        kind: d.kind,
        title: d.title,
        priceSek: d.priceSek,
        mockupUrl: d.mockupUrl,
        variant: d.variant ?? "",
        label: variant ? variantLabel(variant) : "",
        ...(spec?.kind === "plagg" && (spec as GarmentSpec).color ? { color: (spec as GarmentSpec).color } : {}),
        ...(spec?.kind === "plagg" && spec.review ? { review: spec.review, tre: nwgTreSpec(d.spec, tryckUrlSpec(d.spec)) } : {}),
        ...(spec?.kind === "halsduk" && spec.note ? { note: spec.note } : {}),
      };
    }),
  });
}
