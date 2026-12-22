import { ACCESS_COOKIE, hasAccess } from "@/lib/access";
import { egenMedSku } from "@/lib/egna/lager";
import { inloggningFran } from "@/lib/konto/session";
import { kontoNyckel } from "@/lib/konto/kaka";
import { anvandarensKlubbar } from "@/lib/konto/repo";
import { arKlubbsparr } from "@/lib/konto/roller";
import { lasSignerad, signera } from "@/lib/konto/token";
import { nwgMiljo } from "@/lib/miljo";
import { clubAccess } from "@/lib/newwave/clubLink";
import { keyOk, roleFromRequest, shopKey } from "@/lib/poc/auth";
import { query } from "@/lib/poc/db";
import { kanalensProdukter, kanalMedNyckel, nyckelUr } from "./kanaler";

/**
 * Vem som får se en klubbprodukts bilder: trycket, mockupen, 3D-vyn och förhandsbilden av en halsduk med namn.
 * Adresserna bär bara ett id, så varje bild kontrollerar själv vem som frågar.
 *
 * - Bolagets egen personal ser allt i bolaget, också det som inte är publicerat. Säljare, partner och klubbar ser det
 *   som är publicerat för deras egna klubbar.
 * - Tryckeriet och stickeriet ser produkterna de kan få att tillverka.
 * - En försäljningskanal med sin nyckel ser kanalens publicerade produkter, och butikens nyckel de publicerade.
 * - En signerad adress gäller den produkt den är utställd för, tills den går ut. Så hämtar serverns egen webbläsare
 *   3D-bilden, och så hämtar en webbshop bilderna i produktflödet.
 * - Den som bara har sajtens lösenord (demobutikerna) ser det som är publicerat. I New Waves miljö finns inga
 *   demobutiker, och då räcker det inte. En klubbs personliga länk visar bara den klubbens produkter.
 */

export type Bildprodukt = { id: string; designId: string; clubId: string; status: string };

const nyckel = () => `${kontoNyckel()}:bild`;

/** Signerad del av adressen för en produkts bilder: i så här många dagar, eller till en bestämd tid. */
export const bildSignatur = (clubProductId: string, tid: number | Date) => signera(nyckel(), { cp: clubProductId }, tid instanceof Date ? tid.getTime() : Date.now() + tid * 24 * 60 * 60 * 1000);
export const giltigBildSignatur = (varde: string | null | undefined, clubProductId: string) => lasSignerad<{ cp?: string }>(nyckel(), varde)?.cp === clubProductId;

/** Kampanjens bolag ändras aldrig, så det hålls i minnet. */
const bolagAv = new Map<string, string>();
export async function designensBolag(designId: string): Promise<string | null> {
  const hit = bolagAv.get(designId);
  if (hit) return hit;
  const [r] = await query<{ company_id: string }>("SELECT company_id FROM designs WHERE id = $1", [designId]);
  if (r) {
    if (bolagAv.size > 5000) bolagAv.clear();
    bolagAv.set(designId, r.company_id);
  }
  return r?.company_id ?? null;
}

function kaka(req: Request, namn: string) {
  for (const del of (req.headers.get("cookie") ?? "").split(";")) {
    const i = del.indexOf("=");
    if (i > 0 && del.slice(0, i).trim() === namn) return del.slice(i + 1).trim();
  }
}

/** Vad den som frågar får se av klubbens produkter i kampanjens bolag: allt, det publicerade, eller inget. */
async function omfattning(req: Request, companyId: string, clubId: string): Promise<"allt" | "publicerat" | null> {
  const inne = await inloggningFran(req);
  if (inne) {
    if (inne.company?.id !== companyId) return null;
    if (!arKlubbsparr(inne.role)) return "allt";
    if ((await anvandarensKlubbar(inne.user.id, companyId)).includes(clubId)) return "publicerat";
    // En annan klubb: bara det som sajtens lösenord visar för vem som helst (demobutikerna).
    return !nwgMiljo() && (await hasAccess(kaka(req, ACCESS_COOKIE))) ? "publicerat" : null;
  }
  if (await roleFromRequest(req, "craft")) return companyId === "craft" ? "allt" : null;
  if ((await roleFromRequest(req, "tryckeri")) || (await roleFromRequest(req, "stickeri"))) return "allt";
  if (nwgMiljo()) return null;
  // Sajtens lösenord, eller klubbens och supporterns personliga länk (lib/newwave/clubLink.ts).
  return (await hasAccess(kaka(req, ACCESS_COOKIE))) || (await clubAccess(new URL(req.url), req.method, (namn) => kaka(req, namn)))?.id === clubId ? "publicerat" : null;
}

/** Får anropet se produktens bilder? */
export async function farSeProdukt(req: Request, p: Bildprodukt): Promise<boolean> {
  if (arServern(req)) return true;
  if (giltigBildSignatur(new URL(req.url).searchParams.get("n"), p.id)) return true;
  const given = nyckelUr(req);
  if (given) {
    const k = await kanalMedNyckel(given);
    if (k) return (await kanalensProdukter(k, [p.id])).has(p.id);
    // Butikens egen nyckel hör till Crafts shop.
    if (keyOk(given, shopKey())) return p.status === "publicerad" && (await designensBolag(p.designId)) === "craft";
  }
  const bolag = await designensBolag(p.designId);
  if (!bolag) return false;
  const far = await omfattning(req, bolag, p.clubId);
  return far === "allt" || (far === "publicerat" && p.status === "publicerad");
}

/** Får anropet se bilden som `kolumn` = `varde` gör på klubbens plagg? Personalen i bolaget alltid; andra det som är publicerat. */
async function farSeKlubbens(req: Request, bolag: string, clubId: string, kolumn: "design_id" | "sku", varde: string): Promise<boolean> {
  const signerad = new URL(req.url).searchParams.get("n");
  const given = nyckelUr(req);
  if (signerad || given) {
    const rader = await query<{ id: string; status: string }>(`SELECT id, status FROM club_products WHERE ${kolumn} = $1 AND club_id = $2`, [varde, clubId]);
    if (signerad && rader.some((r) => giltigBildSignatur(signerad, r.id))) return true;
    const k = await kanalMedNyckel(given);
    if (k) return (await kanalensProdukter(k, rader.map((r) => r.id))).size > 0;
    if (keyOk(given, shopKey())) return bolag === "craft" && rader.some((r) => r.status === "publicerad");
  }
  const far = await omfattning(req, bolag, clubId);
  if (far !== "publicerat") return far === "allt";
  return (await query(`SELECT 1 FROM club_products WHERE ${kolumn} = $1 AND club_id = $2 AND status = 'publicerad' LIMIT 1`, [varde, clubId])).length > 0;
}

/**
 * Får anropet se kampanjens uppladdade konstverk på en klubbs plagg? Personalen i bolaget alltid; andra när klubben har
 * en publicerad produkt med kampanjen.
 */
export async function farSeDesign(req: Request, designId: string, clubId: string): Promise<boolean> {
  if (arServern(req)) return true;
  const bolag = await designensBolag(designId);
  return bolag !== null && farSeKlubbens(req, bolag, clubId, "design_id", designId);
}

/**
 * Får anropet se bolagets egna produkt (lib/egna) på en klubb? Fotot är bolagets eget: ett annat bolag ser det inte, och
 * klubbar, partner och säljare när klubben har produkten publicerad. New Waves plagg har ingen sådan gräns.
 */
export async function farSeArtikel(req: Request, sku: string, clubId: string): Promise<boolean> {
  const bolag = egenMedSku(sku)?.companyId;
  return !bolag || arServern(req) || farSeKlubbens(req, bolag, clubId, "sku", sku);
}

/**
 * Klubbprodukterna som en sparad fil är en bild av: miljöbilden, plaggfotot och 3D-bilden. Samma fotografi kan höra
 * till flera. Tomt för alla andra filer (halsduksagentens, loggor, demons), som inte hör till en klubbprodukt.
 */
export async function filensProdukter(filId: string): Promise<Bildprodukt[]> {
  const tabeller = await query<{ namn: string }>("SELECT t AS namn FROM unnest(ARRAY['poc_scene_photos', 'poc_garment_photos', 'nwg_trebilder']) t WHERE to_regclass(t) IS NOT NULL");
  if (!tabeller.length) return [];
  return query<Bildprodukt>(
    `SELECT c.id, c.design_id AS "designId", c.club_id AS "clubId", c.status FROM club_products c
     WHERE c.id IN (${tabeller.map((t) => `SELECT club_product_id FROM ${t.namn} WHERE url = $1`).join(" UNION ")})`,
    [`/api/v1/files/${filId}`],
  );
}

/**
 * Servern hämtar bilderna från sina egna adresser utan inloggning (mejlen, filmerna, PDF:erna i lib/poc). De anropen
 * bär en egen nyckel som bara servern kan göra.
 */
export const SERVER_RUBRIK = "x-nw-server";
export const serverNyckel = () => signera(nyckel(), { server: true }, Date.now() + 5 * 60_000);
export const arServern = (req: Request) => lasSignerad<{ server?: boolean }>(nyckel(), req.headers.get(SERVER_RUBRIK))?.server === true;
