import { godkannAiLogg } from "@/lib/ai/logg";
import { behorigFran, publiceringsSparr } from "@/lib/konto/atkomst";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { z } from "zod";
import { valbaraProdukter } from "@/lib/bolag/produkter";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { clubProductDrafts, ColorChoices, godkandaUtkast, VariantChoices, ZoneChoices } from "@/lib/poc/build";
import { catalogProduct, sellable } from "@/lib/poc/catalog";
import { havStopp, HavStoppSchema } from "@/lib/poc/havStopp";
import { medSparadeJusteringar } from "@/lib/poc/justering";
import { getDesign, upsertClubProducts } from "@/lib/poc/store";
import { flodeslage } from "@/lib/halsduk/lage";
import { doldIFlodet } from "@/lib/poc/urval";

export const maxDuration = 120;

const Body = z.object({
  /** Högst några hundra klubbar per anrop: Crafts klubbkollektion skickar dem i omgångar om 250. */
  clubIds: z.array(z.string().regex(/^[a-z0-9-]{1,80}$/)).min(1).max(6000),
  skus: z.array(z.string().max(40)).min(1).max(20),
  /** Plaggets färg per artikelnummer (se ColorChoices i lib/poc/build.ts). */
  colors: ColorChoices.optional(),
  /** Wordmarkets texter per klubb, en produkt per variant (se VariantChoices i lib/poc/build.ts). Saknas = mallens egna. */
  variants: VariantChoices.optional(),
  /** Tryckets plats per artikelnummer på New Waves blankplagg (se ZoneChoices i lib/poc/build.ts). */
  zones: ZoneChoices.optional(),
  /** Klubbens typsnitt ur klubbregistret i stället för wordmarkets, för klubbarna som har ett. */
  klubbensTypsnitt: z.boolean().optional(),
  /** Bildgranskarens stopp hävda av en person med behörigheten att godkänna: vilka, och en motivering som loggas. */
  havStopp: HavStoppSchema.optional(),
});

/**
 * Gör designen till varje vald klubbs egen och publicerar den i klubbarnas Intersport-shoppar: en klubbprodukt per
 * klubb, variant och artikel. Att publicera igen uppdaterar produkterna i stället för att skapa nya (och lägger
 * tillbaka borttagna), så en avbruten omgång kan skickas om. Ett pris som Craft satt i shoppen behålls. Kräver Crafts
 * inloggning.
 *
 * Före skapandet granskas tryckets yta på New Waves blankplagg av bildgranskaren, i plaggets färg. Det som inte är
 * godkänt skapas inte och kommer tillbaka i `stoppade` med skälet.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await publiceringsSparr(req, "shoppar");
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Välj minst en klubb och en produkt." }, { status: 400 });
  // Ett okänt artikelnummer ska inte bara falla bort – då tror den som publicerar att produkten finns i shopparna.
  // En produkt som inte säljs längre (hubben har tagit bort den) går inte heller att publicera.
  const unknown = parsed.data.skus.filter((sku) => !sellable(sku));
  if (unknown.length) return Response.json({ error: `Okända artikelnummer, eller produkter som inte säljs längre: ${unknown.join(", ")}. Se /api/v1/catalog.` }, { status: 400 });
  // Stickat och broderat är dolt i flödet när bolaget inte slagit på det (lib/poc/urval.ts, lib/halsduk/lage.ts): då
  // skapas bara New Waves blankplagg, också när en äldre länk eller plan ber om halsduken.
  const lage = await flodeslage(bolag);
  const skus = parsed.data.skus.filter((sku) => !doldIFlodet(catalogProduct(sku) ?? { kind: "plagg" }, lage));
  if (!skus.length) return Response.json({ error: "Produkterna finns inte med i flödet just nu. Välj plagg ur New Waves sortiment." }, { status: 400 });
  const valbara = await valbaraProdukter(bolag, skus);
  if (valbara.length < skus.length) return Response.json({ error: `Bolaget har valt bort: ${skus.filter((s) => !valbara.includes(s)).join(", ")}.` }, { status: 403 });
  try {
    const design = await getDesign(id, bolag);
    if (!design) return Response.json({ error: "Designen finns inte." }, { status: 404 });
    // Bolaget arbetar bara med sina klubbar (lib/konto: klubbar per bolag).
    const klubbar = await tillatnaKlubbar(bolag, parsed.data.clubIds);
    if (!klubbar.length) return Response.json({ error: "Klubbarna hör inte till bolaget." }, { status: 403 });
    const all = await clubProductDrafts(design, klubbar, skus, { colors: parsed.data.colors, variants: parsed.data.variants, zones: parsed.data.zones, klubbensTypsnitt: parsed.data.klubbensTypsnitt });
    if (!all.length) return Response.json({ error: "Inga av klubbarna eller produkterna finns." }, { status: 400 });
    // Ett hävt stopp: de namngivna stoppen skapas, med personen, tiden och motiveringen i produktens granskning. Stopp
    // som personen inte har sett (en annan färg eller yta hos en klubb utanför förhandsvisningen) gäller fortfarande.
    let alla = all;
    let havda = 0;
    if (parsed.data.havStopp) {
      const godkannare = await behorigFran(req, "godkanna");
      if (!godkannare) return Response.json({ error: "Det krävs behörigheten att godkänna för att häva ett stopp." }, { status: 403 });
      ({ utkast: alla, havda } = havStopp(all, parsed.data.havStopp, godkannare.namn));
    }
    const { ok: godkanda, stoppade } = godkandaUtkast(alla);
    const { utkast: drafts } = await medSparadeJusteringar(godkanda);
    const rows = drafts.length ? await upsertClubProducts(drafts.map((d) => ({ ...d, status: "publicerad" as const }))) : [];
    const clubIds = [...new Set(rows.map((r) => r.clubId))];
    const vem = await vemFran(req);
    // Det hävda stoppet först: publiceringen är följden av det, och historiken läses i den ordningen.
    if (havda) await logga({ handelse: "stopp_havt", vem, companyId: bolag, designId: id, detalj: { antal: havda, motivering: parsed.data.havStopp?.motivering } });
    if (rows.length) await logga({ handelse: "publicerad", vem, companyId: bolag, designId: id, detalj: { produkter: rows.length, klubbar: clubIds.length, artiklar: [...new Set(rows.map((r) => r.sku))] } });
    // Personen som publicerar står för bildgranskarens besked om produkterna (AI-loggen, lib/ai/logg.ts).
    if (rows.length) await godkannAiLogg({ bolag, funktioner: ["granskning"], vem, design: id });
    if (stoppade.length) await logga({ handelse: "stoppad", vem, companyId: bolag, designId: id, detalj: { antal: stoppade.length, exempel: stoppade.slice(0, 200) } });
    return Response.json({ design, published: rows.length, clubs: clubIds.length, clubIds, skus: [...new Set(rows.map((r) => r.sku))], stoppade: stoppade.slice(0, 200), stoppadeAntal: stoppade.length });
  } catch (e) {
    console.error("craft/designs/publish", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte publicera designen." }, { status: 500 });
  }
}
