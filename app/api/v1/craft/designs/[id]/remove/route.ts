import { KANAL_AV, kanalPa } from "@/lib/bolag/publicering";
import { publiceringsSparr } from "@/lib/konto/atkomst";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { z } from "zod";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { getDesign, setClubProducts } from "@/lib/poc/store";

const Body = z.object({ restore: z.array(z.string().max(40)).max(20_000).optional() }).nullable();

/**
 * Tar bort designen ur alla klubbars shoppar: varje publicerad klubbprodukt med designen får status "borttagen" och
 * syns inte längre, men finns kvar för ordrarna som redan har den. Med `{ restore: ids }` läggs de tillbaka (ångra).
 * Kräver Crafts inloggning.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await publiceringsSparr(req);
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  const restore = parsed.data?.restore;
  // Att lägga tillbaka är att publicera; att ta bort går också när bolaget har stängt av shopparna.
  if (restore && !(await kanalPa(bolag, "shoppar"))) return Response.json({ error: KANAL_AV.shoppar }, { status: 403 });
  try {
    if (!(await getDesign(id, bolag))) return Response.json({ error: "Designen finns inte." }, { status: 404 });
    const rows = restore
      ? await setClubProducts({ ids: restore, designId: id, from: ["borttagen"], bolag }, { status: "publicerad" })
      : await setClubProducts({ designId: id, from: ["publicerad"], bolag }, { status: "borttagen" });
    if (rows.length) await logga({ handelse: restore ? "tillbaka" : "borttagen", vem: await vemFran(req), companyId: bolag, designId: id, detalj: { produkter: rows.length } });
    return Response.json({ [restore ? "restored" : "removed"]: rows.length, ids: rows.map((r) => r.id), clubs: new Set(rows.map((r) => r.clubId)).size });
  } catch (e) {
    console.error("craft/designs/remove", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte ta bort designen ur shopparna." }, { status: 500 });
  }
}
