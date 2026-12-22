import { deleteFile } from "@/lib/store";
import { query } from "./db";

/**
 * Originalen till beskurna AI-bilder: tabellen poc_ai_original (./originalSchema.ts). En fil tas bort först när ingen
 * produkts bild och inget original använder den.
 */

type Slag = "miljo" | "plagg";
const FIL = /^\/api\/v1\/files\/([A-Za-z0-9._-]+)$/;

/** Tar bort filen när ingen rad använder den längre. */
export async function slappFil(url: string): Promise<void> {
  const fil = FIL.exec(url)?.[1];
  if (!fil) return;
  const [anvands] = await query("SELECT 1 FROM poc_scene_photos WHERE url = $1 UNION ALL SELECT 1 FROM poc_garment_photos WHERE url = $1 UNION ALL SELECT 1 FROM poc_ai_original WHERE url = $1 LIMIT 1", [url]);
  if (!anvands) await deleteFile(fil).catch(() => {});
}

/** Bilden har gjorts om eller tagits bort: originalet till den förra behövs inte längre. */
export async function glomOriginal(slag: Slag, clubProductId: string): Promise<void> {
  const rader = await query<{ url: string }>("DELETE FROM poc_ai_original WHERE slag = $1 AND club_product_id = $2 RETURNING url", [slag, clubProductId]);
  for (const r of rader) await slappFil(r.url);
}

/** Vilka av AI-bilderna som är beskurna och går att få tillbaka hela, som "miljo:<produkt>". */
export async function beskurnaBilder(bilder: { slag: Slag; id: string; url: string }[]): Promise<Set<string>> {
  if (!bilder.length) return new Set();
  const rader = await query<{ slag: Slag; id: string; url: string }>("SELECT slag, club_product_id AS id, beskuren_url AS url FROM poc_ai_original WHERE club_product_id = ANY($1)", [[...new Set(bilder.map((b) => b.id))]]);
  const finns = new Set(rader.map((r) => `${r.slag}:${r.id}:${r.url}`));
  return new Set(bilder.filter((b) => finns.has(`${b.slag}:${b.id}:${b.url}`)).map((b) => `${b.slag}:${b.id}`));
}
