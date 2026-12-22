import { KANAL_AV, kanalPa } from "@/lib/bolag/publicering";
import { publiceringsSparr } from "@/lib/konto/atkomst";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { z } from "zod";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { catalogProduct } from "@/lib/poc/catalog";
import { getClubProduct, getDesign, orderCounts, setClubProducts } from "@/lib/poc/store";
import { shopProductView } from "../view";

const Body = z
  .object({
    /** "borttagen" tar bort produkten ur shoppen (den finns kvar för ordrarna som redan har den), "publicerad" lägger tillbaka den. */
    status: z.enum(["publicerad", "borttagen"]).optional(),
    /** Hela kronor; null går tillbaka till katalogpriset. */
    priceSek: z.number().int().positive().max(100_000).nullable().optional(),
    /** Priset i euro för klubbar i Tyskland, högst två decimaler; null tar bort det. */
    priceEur: z.number().positive().max(10_000).multipleOf(0.01).nullable().optional(),
  })
  .refine((b) => b.status !== undefined || b.priceSek !== undefined || b.priceEur !== undefined);

/** Ändrar en klubbprodukt i shoppen: tar bort den, lägger tillbaka den eller sätter priset. Kräver Crafts inloggning. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await publiceringsSparr(req);
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ange status eller pris (hela kronor, eller euro med högst två decimaler)." }, { status: 400 });
  // Att lägga tillbaka är att publicera; att ta bort går också när bolaget har stängt av shopparna.
  if (parsed.data.status === "publicerad" && !(await kanalPa(bolag, "shoppar"))) return Response.json({ error: KANAL_AV.shoppar }, { status: 403 });
  try {
    const product = await getClubProduct(id, bolag);
    if (!product) return Response.json({ error: "Produkten finns inte." }, { status: 404 });
    const { status, priceSek, priceEur } = parsed.data;
    const price = priceSek === undefined ? {} : priceSek === null ? { priceSek: catalogProduct(product.sku)?.priceSek ?? product.priceSek, customPrice: false } : { priceSek, customPrice: true };
    const [changed] = await setClubProducts({ ids: [id], bolag }, { ...(status ? { status } : {}), ...price, ...(priceEur !== undefined ? { priceEur } : {}) });
    await logga({ handelse: status === "borttagen" ? "borttagen" : status === "publicerad" ? "tillbaka" : "produkt_andrad", vem: await vemFran(req), clubProductId: id, detalj: { ...(status ? { status } : {}), ...(priceSek !== undefined ? { prisSek: priceSek ?? "katalogpriset" } : {}), ...(priceEur !== undefined ? { prisEur: priceEur ?? "inget" } : {}) } });
    const [design, orders] = await Promise.all([getDesign(changed.designId, bolag), orderCounts([id])]);
    return Response.json({ product: shopProductView(changed, design ?? undefined, orders[id] ?? 0) });
  } catch (e) {
    console.error("craft/products/patch", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte ändra produkten." }, { status: 500 });
  }
}
