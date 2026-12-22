import { publiceringsSparr } from "@/lib/konto/atkomst";
import { z } from "zod";
import { valbaraProdukter } from "@/lib/bolag/produkter";
import { egenMedSku } from "@/lib/egna/lager";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";
import { AUTO_COLOR, clubProductDrafts, ColorChoices, godkandaUtkast, harKlubbensTypsnitt, pocClub, VariantChoiceSchema } from "@/lib/poc/build";
import { catalogProduct, sellable } from "@/lib/poc/catalog";
import { andradeProdukter, faltText } from "@/lib/poc/gorOm";
import { flodeslage } from "@/lib/halsduk/lage";
import { doldIFlodet } from "@/lib/poc/urval";
import { regKlubb } from "@/lib/register/klubbar";
import { avvisade } from "@/lib/register/profil";
import { medSparadeJusteringar } from "@/lib/poc/justering";
import { getDesign, listClubProducts, listDesigns, orderCounts, upsertClubProducts } from "@/lib/poc/store";
import { shopProductView } from "./view";

export const maxDuration = 60;

const CLUB = z.string().regex(/^[a-z0-9-]{1,80}$/);

/**
 * En klubbs alla klubbprodukter, från alla designer och med alla statusar, för Crafts shopvy: bild, titel, pris,
 * status och hur många ordrar som har produkten. Kräver Crafts inloggning.
 */
export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const clubId = CLUB.safeParse(new URL(req.url).searchParams.get("clubId"));
  if (!clubId.success) return Response.json({ error: "Ange klubben (clubId)." }, { status: 400 });
  try {
    const [products, designs] = await Promise.all([listClubProducts({ clubId: clubId.data, bolag }), listDesigns(bolag)]);
    const byId = new Map(designs.map((d) => [d.id, d]));
    const orders = await orderCounts(products.map((p) => p.id));
    // Produkter som skapades med äldre uppgifter än de som nu är godkända i klubbregistret (lib/poc/gorOm.ts).
    const andrade = await andradeProdukter({ bolag, clubId: clubId.data });
    // En avvisad klubb finns inte i klubbvalet, men det som ligger i dess shop ska gå att ta bort.
    const avvisad = products.length && (await avvisade()).has(clubId.data) ? ((await regKlubb(clubId.data))?.namn ?? clubId.data) : undefined;
    return Response.json({ ...(avvisad ? { avvisad } : {}), products: products.map((p) => shopProductView(p, byId.get(p.designId), orders[p.id] ?? 0)), andrade: { ids: andrade.map((a) => a.id), vad: faltText([...new Set(andrade.flatMap((a) => a.falt))]) } });
  } catch (e) {
    console.error("craft/products", e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte läsa klubbens produkter." }, { status: 500 });
  }
}

const Body = z.object({
  clubId: CLUB,
  designId: z.string().min(1).max(40),
  sku: z.string().min(1).max(40),
  /** Wordmarkets texter i produkten; saknas = mallens egna. */
  variant: VariantChoiceSchema.optional(),
  /** Plaggets färg: "auto", "klubb" eller #RRGGBB (se ColorChoices i lib/poc/build.ts). */
  color: z.string().max(10).optional(),
});

/**
 * Lägger till en produkt i en klubbs shop: designen, varianten, artikeln och färgen, publicerad direkt. Finns samma
 * design, variant och artikel redan hos klubben uppdateras den (och läggs tillbaka om den var borttagen); `existed`
 * säger då vilken status den hade. Kräver Crafts inloggning.
 */
export async function POST(req: Request) {
  const sparr = await publiceringsSparr(req, "shoppar");
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Välj design, artikel och färg." }, { status: 400 });
  const { clubId, designId, sku, variant, color } = parsed.data;
  if (!sellable(sku)) return Response.json({ error: catalogProduct(sku) ? `${sku} säljs inte längre.` : `Okänt artikelnummer: ${sku}.` }, { status: 400 });
  // Som i publiceringen: det som är dolt i flödet för bolaget (halsduken, lib/halsduk/lage.ts) läggs inte i en shop.
  if (doldIFlodet(catalogProduct(sku)!, await flodeslage(bolag))) return Response.json({ error: "Produkten finns inte med i flödet just nu." }, { status: 400 });
  const colors = color && color !== AUTO_COLOR ? ColorChoices.safeParse({ [sku]: color }) : null;
  if (colors && !colors.success) return Response.json({ error: "Okänd färg." }, { status: 400 });
  try {
    const [design, club, tillaten] = await Promise.all([getDesign(designId, bolag), pocClub(clubId), tillatnaKlubbar(bolag, [clubId])]);
    if (!design) return Response.json({ error: "Designen finns inte." }, { status: 404 });
    if (!club) return Response.json({ error: "Klubben finns inte." }, { status: 404 });
    if (!tillaten.length) return Response.json({ error: "Klubben hör inte till bolaget." }, { status: 403 });
    if (!(await valbaraProdukter(bolag, [sku])).length) return Response.json({ error: `Bolaget har valt bort ${sku}.` }, { status: 403 });
    const syskon = await listClubProducts({ clubId, designId, bolag });
    const [draft] = await clubProductDrafts(design, [clubId], [sku], { colors: colors?.data, variants: variant ? { [clubId]: [variant] } : undefined, klubbensTypsnitt: syskon.some((p) => harKlubbensTypsnitt(p.spec ?? {})) });
    if (!draft) return Response.json({ error: "Produkten gick inte att göra för klubben." }, { status: 400 });
    // Bildgranskaren har sista ordet om tryckets yta i plaggets färg: är den stoppad skapas produkten inte.
    const [stopp] = godkandaUtkast([draft]).stoppade;
    if (stopp)
      return Response.json(
        { error: stopp.yta === "Halsduken" ? `Halsduken går inte att sticka. ${stopp.skal ?? ""}`.trim() : stopp.besked === "ogranskad" ? "Tryckets yta kunde inte bildgranskas just nu. Försök igen om en stund." : egenMedSku(sku) ? `Produkten går inte att göra med designen. ${stopp.skal ?? ""}`.trim() : `Trycket får inte plats på plagget i ${stopp.farg || "den färgen"}${stopp.skal ? `: ${stopp.skal}` : "."} Välj en annan färg.` },
        { status: 409 },
      );
    const before = syskon.find((p) => p.sku === draft.sku && (p.variant ?? "") === (draft.variant ?? ""));
    const [product] = await upsertClubProducts((await medSparadeJusteringar([draft])).utkast.map((d) => ({ ...d, status: "publicerad" as const })));
    return Response.json({ product: shopProductView(product, design), existed: before?.status ?? null });
  } catch (e) {
    console.error("craft/products", clubId, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte lägga till produkten." }, { status: 500 });
  }
}
