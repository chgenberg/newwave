import { query } from "@/lib/poc/db";
import { iSammanhang, rensaAnropslogg } from "./anropslogg";
import { nwgLage } from "./config";
import { pausKvar } from "./paus";
import { nwgSchemaKlar, stamAvKatalogen } from "./stil";

/**
 * Läget tillbaka från New Wave: en gång om dygnet läses deras katalog, och för varje uppladdad produkt sparas om den
 * syns där. Skillnaden mot vårt eget läge visas i översikten. Deras gränssnitt listar bara det som är påslaget, så en
 * produkt som inte syns räknas som avstängd.
 *
 * Bara läsning, och bara när något är uppladdat: utan uppladdade produkter görs inget anrop. `NWG_AVLASNING=av`
 * stänger av den dagliga läsningen; knappen "Stäm av" på integrationssidan finns ändå.
 */

const NYCKEL = "nwg-avlasning";
const VAR_MS = 24 * 60 * 60 * 1000;
/** Gick det inte att läsa görs ett nytt försök först efter så här lång tid. */
const OM_MS = 60 * 60 * 1000;

export type Avlasning = { at: string | null; skiljer: number; last: number };

/** Körs av serverns timer varje minut; gör något högst en gång om dygnet. Ger true när katalogen lästes. */
export async function korAvlasning(nu = Date.now()): Promise<boolean> {
  if (process.env.NWG_AVLASNING === "av" || !nwgLage().redo) return false;
  await nwgSchemaKlar();
  if (!(await query("SELECT 1 FROM nwg_styles WHERE sent_at IS NOT NULL LIMIT 1")).length) return false;
  if ((await pausKvar("api")) > 0) return false;
  // En process i taget: den som först flyttar tiden framåt får göra läsningen.
  const [min] = await query(
    `INSERT INTO koppling_lage (nyckel, varde, andrad_av) VALUES ($1, jsonb_build_object('nasta', $2::bigint), 'plattformen')
     ON CONFLICT (nyckel) DO UPDATE SET varde = koppling_lage.varde || jsonb_build_object('nasta', $2::bigint), updated_at = now()
       WHERE COALESCE((koppling_lage.varde->>'nasta')::bigint, 0) <= $3::bigint RETURNING nyckel`,
    [NYCKEL, nu + OM_MS, nu],
  );
  if (!min) return false;
  await iSammanhang({ vem: "Plattformen", anledning: "Daglig avläsning" }, () => stamAvKatalogen());
  await query("UPDATE koppling_lage SET varde = varde || jsonb_build_object('nasta', $2::bigint, 'last', $3::bigint) WHERE nyckel = $1", [NYCKEL, nu + VAR_MS, nu]);
  return true;
}

const g = globalThis as unknown as { nwgStadning?: number };

/** Gallringen av anropsloggen, en gång i timmen per process. */
export async function stadaKopplingen(nu = Date.now()): Promise<void> {
  if (nu - (g.nwgStadning ?? 0) < 60 * 60 * 1000) return;
  g.nwgStadning = nu;
  await rensaAnropslogg();
}
