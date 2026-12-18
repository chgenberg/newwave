import { clubProductDrafts, godkandaUtkast, readSpec, type StoppatUtkast } from "./build";
import { query, tx } from "./db";
import { type Bolag, getDesign, setClubProducts, upsertClubProducts } from "./store";
import type { ClubProduct, Design } from "./types";
import type { VariantChoice } from "@/components/poc/craft/variants";

/**
 * Versionskedjan för en grunddesign (New Waves krav 4.4): en ny version är en egen design som pekar på kedjans första.
 * När versionen ersätter den förra i shopparna görs klubbversionerna om med samma klubbar, plagg, färger, tryckytor och
 * texter som den förra hade, och den förras produkter tas bort ur shopparna (de finns kvar för ordrarna som redan har
 * dem). Bildgranskaren ser varje ny produkt, precis som vid en vanlig publicering.
 */

export type Version = { id: string; name: string; version: number; createdAt: string; publicerade: number; klubbar: number };

/** Kedjan som designen hör till, äldst först, med hur mycket av varje version som ligger i shopparna. */
export async function versionskedja(designId: string, bolag: Bolag): Promise<Version[]> {
  const rader = await query(
    `WITH rot AS (SELECT coalesce(parent_id, id) AS id FROM designs WHERE id = $1 AND ($2::text IS NULL OR company_id = $2))
     SELECT d.id, d.name, d.version, d.created_at,
       (SELECT count(*) FROM club_products cp WHERE cp.design_id = d.id AND cp.status = 'publicerad') AS publicerade,
       (SELECT count(DISTINCT club_id) FROM club_products cp WHERE cp.design_id = d.id AND cp.status = 'publicerad') AS klubbar
     FROM designs d, rot WHERE d.id = rot.id OR d.parent_id = rot.id ORDER BY d.version, d.created_at`,
    [designId, bolag],
  );
  return rader.map((r) => ({ id: String(r.id), name: String(r.name), version: Number(r.version), createdAt: new Date(r.created_at as string).toISOString(), publicerade: Number(r.publicerade), klubbar: Number(r.klubbar) }));
}

/** En ny version av designen: samma bolag, kedjans nästa nummer, och det nya namnet eller den nya källan. */
export async function nyVersion(designId: string, bolag: Bolag, andring: { name?: string; source?: Design["source"] }): Promise<Design | null> {
  return tx(async (db) => {
    const [d] = await query<{ id: string; name: string; source: Design["source"]; company_id: string; parent_id: string | null }>(
      "SELECT id, name, source, company_id, parent_id FROM designs WHERE id = $1 AND ($2::text IS NULL OR company_id = $2) FOR UPDATE",
      [designId, bolag],
      db,
    );
    if (!d) return null;
    const rot = d.parent_id ?? d.id;
    // Kedjan låses på sin första design, så att två nya versioner samtidigt inte får samma nummer.
    await query("SELECT id FROM designs WHERE id = $1 FOR UPDATE", [rot], db);
    const [{ nasta }] = await query<{ nasta: number }>("SELECT coalesce(max(version), 1) + 1 AS nasta FROM designs WHERE id = $1 OR parent_id = $1", [rot], db);
    const [r] = await query<{ id: string }>(
      "INSERT INTO designs (id, name, source, company_id, parent_id, version) VALUES ('ds-' || substr(md5(random()::text), 1, 12), $1, $2, $3, $4, $5) RETURNING id",
      [andring.name?.trim() || d.name, JSON.stringify(andring.source ?? d.source), d.company_id, rot, nasta],
      db,
    );
    return { id: r.id, name: andring.name?.trim() || d.name, source: andring.source ?? d.source, createdAt: new Date().toISOString() };
  });
}

/** Valen som en publicerad klubbprodukt gjordes med: färgen (om den valdes), tryckytan och wordmarkets texter. */
function valen(p: ClubProduct) {
  const spec = readSpec(p.spec);
  const farg = spec?.kind === "plagg" && spec.color?.how === "vald" ? spec.color.hex : undefined;
  const yta = spec?.kind === "plagg" ? spec.print.zone : undefined;
  const v = spec && "variant" in spec ? spec.variant : spec?.kind === "plagg" && spec.design.type === "ordmall" ? spec.design.variant : undefined;
  const variant: VariantChoice | undefined = v ? { main: { from: "egen", text: v.main ?? "" }, sub: { from: "egen", text: v.sub ?? "" } } : undefined;
  return { farg, yta, variant };
}

export type Ersattning = { publicerade: number; klubbar: number; borttagna: number; stoppade: StoppatUtkast[] };

/**
 * Den nya versionen ersätter den förra i shopparna: klubbversionerna görs om och publiceras, och den förras produkter
 * tas bort ur shopparna – bara för klubbar och plagg där den nya produkten blev godkänd, så att ingen shop blir tom
 * för att bildgranskaren stoppade något.
 */
export async function ersattIShopparna(franId: string, tillId: string, bolag: Bolag): Promise<Ersattning | null> {
  const [fran, till] = await Promise.all([getDesign(franId, bolag), getDesign(tillId, bolag)]);
  if (!fran || !till) return null;
  const gamla = (await query("SELECT * FROM club_products WHERE design_id = $1 AND status = 'publicerad'", [franId])).map((r) => ({
    id: String(r.id),
    clubId: String(r.club_id),
    sku: String(r.sku),
    spec: r.spec as Record<string, unknown>,
  }));
  if (!gamla.length) return { publicerade: 0, klubbar: 0, borttagna: 0, stoppade: [] };
  // Samma val som förut. Färgen och tryckytan gäller per artikelnummer; varianterna per klubb.
  const colors: Record<string, string> = {};
  const zones: Record<string, string> = {};
  const variants: Record<string, VariantChoice[]> = {};
  for (const g of gamla) {
    const v = valen(g as unknown as ClubProduct);
    if (v.farg) colors[g.sku] ??= v.farg;
    if (v.yta) zones[g.sku] ??= v.yta;
    if (v.variant) {
      const lista = (variants[g.clubId] ??= []);
      if (!lista.some((x) => x.main.text === v.variant!.main.text && x.sub.text === v.variant!.sub.text)) lista.push(v.variant);
    }
  }
  const klubbar = [...new Set(gamla.map((g) => g.clubId))];
  const skus = [...new Set(gamla.map((g) => g.sku))];
  const utkast = await clubProductDrafts(till, klubbar, skus, { colors, zones: zones as never, variants });
  const { ok, stoppade } = godkandaUtkast(utkast);
  const nya = ok.length ? await upsertClubProducts(ok.map((d) => ({ ...d, status: "publicerad" as const }))) : [];
  const ersatta = new Set(nya.map((n) => `${n.clubId}\n${n.sku}`));
  const bort = gamla.filter((g) => ersatta.has(`${g.clubId}\n${g.sku}`)).map((g) => g.id);
  const borttagna = bort.length ? await setClubProducts({ ids: bort, designId: franId, from: ["publicerad"], bolag }, { status: "borttagen" }) : [];
  return { publicerade: nya.length, klubbar: new Set(nya.map((n) => n.clubId)).size, borttagna: borttagna.length, stoppade };
}
