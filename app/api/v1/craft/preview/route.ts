import { z } from "zod";
import { roleFromRequest } from "@/lib/poc/auth";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { variantLabel } from "@/components/poc/craft/variants";
import { nwgTreSpec, tryckUrlSpec } from "@/lib/nwg/tre";
import { clubProductDrafts, ColorChoices, type GarmentSpec, readSpec, type ScarfSpec, stickkontroll, VariantChoices, ZoneChoices } from "@/lib/poc/build";
import { catalogProduct } from "@/lib/poc/catalog";
import { getDesign } from "@/lib/poc/store";
import { andrasEgna } from "@/lib/egna/lager";
import { utanforPaketet } from "@/lib/halsduk/garn";
import { flodeslage } from "@/lib/halsduk/lage";
import { valtPaket } from "@/lib/halsduk/paket";
import { klubbensNamn } from "@/lib/halsduk/sparad";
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
 * "stoppad" eller "ogranskad" skapas inte) och `tre` (det 3D-vyn behöver). För halsduken är `review` stickeriets
 * kontroll, och `garn` garnerna ur bolagets färgpaket med klubbens färger som ligger långt från sitt garn. En sparad
 * halsduk behåller sina egna garner: `utanforPaketet` är paketets namn när den har andra än det.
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
  // Stickat och broderat är dolt i flödet när bolaget inte slagit på det (lib/halsduk/lage.ts) och visas då inte heller här.
  // Ett annat bolags egna produkter (lib/egna) visas inte alls.
  const lage = await flodeslage(bolag);
  const andras = new Set(andrasEgna(bolag));
  const synliga = skus.filter((sku) => !andras.has(sku) && !doldIFlodet(catalogProduct(sku) ?? { kind: "plagg" }, lage));
  const drafts = await clubProductDrafts(design, clubIds, synliga, { colors, variants, zones, klubbensTypsnitt, bolag, forhandsvisning: true });
  const valt = design.source.type === "fil" && design.source.halsduk ? await valtPaket(bolag) : null;
  const items = await Promise.all(
    drafts.map(async (d) => {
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
        ...(spec?.kind === "halsduk" ? await halsdukensBesked(spec) : {}),
        ...(spec?.kind === "halsduk" && spec.pattern?.type === "sparad" ? await gjordFor(spec.pattern.halsduk.klubb, spec.club) : {}),
        ...(spec?.kind === "halsduk" && spec.pattern?.type === "sparad" && valt && utanforPaketet((await stickkontroll(spec).catch(() => null))?.garner.map((g) => g.hex) ?? [], valt.garner) ? { utanforPaketet: valt.namn } : {}),
      };
    }),
  );
  return Response.json({ items });
}

/** En sparad halsduk bär sin egen klubbs märke och färger: är det en annan klubb än den som får den sägs det. */
async function gjordFor(ref: string, klubb: { id: string; name: string }) {
  if (ref.replace(/^reg:/, "") === klubb.id) return {};
  const namn = await klubbensNamn(ref);
  return namn && namn !== klubb.name ? { gjordFor: namn } : {};
}

/** Stickeriets kontroll (gjord när utkastet gjordes) och garnerna, så som förhandsvisningen visar dem. */
async function halsdukensBesked(spec: ScarfSpec) {
  const garn = await stickkontroll(spec).catch(() => null);
  return {
    ...(spec.note ? { note: spec.note } : {}),
    // `regel`: stickeriets regler går inte att häva, det blir en oläslig halsduk.
    review: { besked: spec.stopp ? ("stoppad" as const) : ("godkänd" as const), yta: "Halsduken", stickat: true, ...(spec.stopp ? { skal: spec.stopp, regel: true } : {}) },
    ...(garn?.market ? { market: true } : {}),
    ...(garn && spec.garn?.paket ? { garn: { paket: spec.garn.paket.namn, ...(spec.garn.niva?.namn ? { niva: spec.garn.niva.namn } : {}), garner: garn.garner, langt: garn.langt.map((l) => ({ farg: l.farg, garn: [l.garn.namn, l.garn.kod].filter(Boolean).join(" ") })) } } : {}),
  };
}
