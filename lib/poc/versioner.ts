import { kopieraDelar } from "@/lib/delar/lagring";
import { kopieraNamnval } from "@/lib/namn/val";
import { valetForYta } from "@/lib/nwg/val";
import { clubProductDrafts, godkandaUtkast, harKlubbensTypsnitt, readSpec, type StoppatUtkast } from "./build";
import { query, tx } from "./db";
import { medHavning } from "./havStopp";
import { medSparadeJusteringar } from "./justering";
import { type Bolag, type ClubProductDraft, getDesign, setClubProducts, upsertClubProducts } from "./store";
import type { ClubProduct, Design } from "./types";
import { STANDARD_VARIANT, type TextChoice, type VariantChoice } from "@/components/poc/craft/variants";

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

/** Klubbarna som har designen i sin shop nu, med antalet produkter. */
export async function versionensKlubbar(designId: string, bolag: Bolag): Promise<{ id: string; name: string; produkter: number }[]> {
  const rader = await query(
    `SELECT p.club_id, max(coalesce(p.spec->'club'->>'name', p.club_id)) AS namn, count(*) AS antal FROM club_products p JOIN designs d ON d.id = p.design_id
     WHERE p.design_id = $1 AND p.status = 'publicerad' AND ($2::text IS NULL OR d.company_id = $2) GROUP BY p.club_id`,
    [designId, bolag],
  );
  return rader.map((r) => ({ id: String(r.club_id), name: String(r.namn), produkter: Number(r.antal) })).sort((a, b) => a.name.localeCompare(b.name, "sv"));
}

/** En ny version av designen: samma bolag, kedjans nästa nummer, samma tillval av namn och nummer, och det nya namnet eller den nya källan. */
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
    await kopieraNamnval(designId, r.id, db);
    // Delarna hör till sitt wordmark: ett annat har andra rader. En ny fil har samma två delar, motivet och märket.
    const kalla = andring.source ?? d.source;
    if (kalla.type === "fil" ? d.source.type === "fil" : d.source.type === "ordmall" && kalla.template === d.source.template) await kopieraDelar(designId, r.id, db);
    return { id: r.id, name: andring.name?.trim() || d.name, source: andring.source ?? d.source, createdAt: new Date().toISOString() };
  });
}

/** Valen som en publicerad klubbprodukt gjordes med: färgen (om den valdes), tryckytan och wordmarkets texter. */
function valen(p: Pick<ClubProduct, "spec">) {
  const spec = readSpec(p.spec);
  const plagg = spec?.kind === "plagg" ? spec : null;
  const farg = plagg?.color?.how === "vald" ? plagg.color.hex : undefined;
  const yta = plagg ? valetForYta(plagg.print.zone) : undefined;
  const v = spec && "variant" in spec ? spec.variant : plagg?.design.type === "ordmall" ? plagg.design.variant : undefined;
  // En rad utan egen text är mallens: en tom egen text räknas som oifylld, och varianten skulle falla bort.
  const rad = (text?: string): TextChoice => (text ? { from: "egen", text } : { from: "mall" });
  const variant: VariantChoice = v ? { main: rad(v.main), sub: rad(v.sub) } : STANDARD_VARIANT;
  return { farg, yta, variant, plagg };
}

type Gammal = { id: string; clubId: string; sku: string; variant: string; egetPris: number | null; euro: number | null; spec: Record<string, unknown> };

/**
 * Den nya versionens utkast för en publicerad klubbprodukt: samma plagg, färg, tryckyta (också New Waves lägre yta,
 * höger bröst och höger ärm), typsnitt och texter. Varje produkt har sina egna val: två klubbar kan ha samma plagg i
 * olika färger och med trycket på olika ställen. Ett hävt stopp följer med när det gäller samma plagg, färg och yta.
 */
async function utkastFor(till: Design, g: Gammal, bolag: Bolag): Promise<ClubProductDraft | null> {
  const { farg, yta, variant, plagg } = valen(g);
  const [nytt] = await clubProductDrafts(till, [g.clubId], [g.sku], {
    variants: { [g.clubId]: [variant] },
    ...(farg ? { colors: { [g.sku]: farg } } : {}),
    ...(yta ? { zones: { [g.sku]: yta } } : {}),
    ...(plagg ? { behall: { [g.sku]: { garment: plagg.product.garment, zone: plagg.print.zone, klubbfarger: plagg.club.colors } } } : {}),
    klubbensTypsnitt: harKlubbensTypsnitt(g.spec),
    ...(bolag ? { bolag } : {}),
  });
  return nytt ? medHavning(nytt, plagg) : null;
}

export type Ersattning = { publicerade: number; klubbar: number; borttagna: number; stoppade: StoppatUtkast[]; /** Produkter vars justerade tryck inte fick plats i den nya versionen och ligger på standardplatsen. */ omjusteras?: number };

/** Vilka klubbar som får den nya versionen (saknas = alla), och om den förra ligger kvar bredvid den i shoppen. */
export type ErsattVal = { klubbar?: readonly string[]; behallGamla?: boolean };

/**
 * Den nya versionen ersätter den förra i shopparna: klubbversionerna görs om och publiceras, och den förras produkter
 * tas bort ur shopparna – bara för klubbar och plagg där den nya produkten blev godkänd, så att ingen shop blir tom
 * för att bildgranskaren stoppade något. Klubbar utanför `klubbar` har kvar den förra versionen.
 */
export async function ersattIShopparna(franId: string, tillId: string, bolag: Bolag, val: ErsattVal = {}): Promise<Ersattning | null> {
  const [fran, till] = await Promise.all([getDesign(franId, bolag), getDesign(tillId, bolag)]);
  if (!fran || !till) return null;
  const gamla = (await query("SELECT * FROM club_products WHERE design_id = $1 AND status = 'publicerad' AND ($2::text[] IS NULL OR club_id = ANY($2)) ORDER BY club_id, sku, variant", [franId, val.klubbar ? [...val.klubbar] : null])).map((r): Gammal => ({
    id: String(r.id),
    clubId: String(r.club_id),
    sku: String(r.sku),
    variant: String(r.variant ?? ""),
    egetPris: r.custom_price ? Number(r.price_sek) : null,
    euro: r.price_eur != null ? Number(r.price_eur) : null,
    spec: r.spec as Record<string, unknown>,
  }));
  if (!gamla.length) return { publicerade: 0, klubbar: 0, borttagna: 0, stoppade: [] };
  const utkast: ClubProductDraft[] = [];
  for (let i = 0; i < gamla.length; i += 8) utkast.push(...(await Promise.all(gamla.slice(i, i + 8).map((g) => utkastFor(till, g, bolag)))).flatMap((d) => (d ? [d] : [])));
  const { ok: godkanda, stoppade } = godkandaUtkast(utkast);
  const { utkast: ok, tappade } = await medSparadeJusteringar(godkanda, franId);
  const nya = ok.length ? await upsertClubProducts(ok.map((d) => ({ ...d, status: "publicerad" as const }))) : [];
  // Crafts egna pris i kronor och priset i euro följer med produkt för produkt.
  const nyckel = (p: { clubId: string; sku: string; variant?: string }) => `${p.clubId}\n${p.sku}\n${p.variant ?? ""}`;
  const forra = new Map(gamla.map((g) => [nyckel(g), g]));
  for (const n of nya) {
    const g = forra.get(nyckel(n));
    if (g?.euro != null) await setClubProducts({ ids: [n.id], bolag }, { priceEur: g.euro });
    if (g?.egetPris != null) await setClubProducts({ ids: [n.id], bolag }, { priceSek: g.egetPris, customPrice: true });
  }
  const ersatta = new Set(nya.map(nyckel));
  const bort = val.behallGamla ? [] : gamla.filter((g) => ersatta.has(nyckel(g))).map((g) => g.id);
  const borttagna = bort.length ? await setClubProducts({ ids: bort, designId: franId, from: ["publicerad"], bolag }, { status: "borttagen" }) : [];
  return { publicerade: nya.length, klubbar: new Set(nya.map((n) => n.clubId)).size, borttagna: borttagna.length, stoppade, ...(tappade ? { omjusteras: tappade } : {}) };
}
