import sharp from "sharp";
import { aiXmp } from "@/lib/ai/markning";
import { deleteFile, loadFile, saveFile } from "@/lib/store";
import type { PhotoKind } from "./content";
import { query, tx } from "./db";
import { MINSTA_DEL } from "./materialFormat";
import { glomOriginal, slappFil } from "./original";

/**
 * Beskär en AI-bild för hand före utskicket (leverantörssvaret 5.5.1): delen man valt blir hela bilden, i samma mått
 * och med AI-uppgiften kvar i filen. Bilden får en ny adress, så godkännandet faller och den måste ses igen
 * (lib/poc/stampel.ts). Originalet finns kvar (./original.ts), och beskärningen går att ångra också när bilden
 * beskurits flera gånger. Ingen modell anropas.
 */

/** Övre vänstra hörnet och storleken, i andelar av bilden (0–1). Formen är alltid bildens egen. */
export type Utsnitt = { x: number; y: number; del: number };

const TABELL: Record<PhotoKind, string> = { miljo: "poc_scene_photos", plagg: "poc_garment_photos" };
const FIL = /^\/api\/v1\/files\/([A-Za-z0-9._-]+)$/;

/** Ger den nya adressen, "bytt" när bilden inte längre är den som visades, eller null när den inte finns. */
export async function beskarAiBild(kind: PhotoKind, clubProductId: string, sedd: string, u: Utsnitt): Promise<string | "bytt" | null> {
  const [rad] = await query<{ url: string }>(`SELECT url FROM ${TABELL[kind]} WHERE club_product_id = $1`, [clubProductId]);
  const fil = rad ? FIL.exec(rad.url)?.[1] : null;
  const bild = fil ? (await loadFile(fil))?.data : null;
  if (!rad || !fil || !bild) return null;
  if (rad.url !== sedd) return "bytt";
  const { width: W = 0, height: H = 0 } = await sharp(bild).metadata();
  const del = Math.min(1, Math.max(MINSTA_DEL, u.del));
  const [width, height] = [Math.round(W * del), Math.round(H * del)];
  const kant = (andel: number, hel: number, bit: number) => Math.min(hel - bit, Math.max(0, Math.round(andel * hel)));
  const ny = await sharp(bild)
    .extract({ left: kant(u.x, W, width), top: kant(u.y, H, height), width, height })
    .resize(W, H, { fit: "fill", kernel: "lanczos3" })
    .withXmp(aiXmp("ai"))
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
  const { id, url } = await saveFile(ny, "jpg");
  // Bara om ingen hunnit byta bilden under tiden. Originalet är bilden före den första beskärningen.
  const byttes = await tx(async (db) => {
    const bytta = await query(`UPDATE ${TABELL[kind]} SET url = $2, created_at = now() WHERE club_product_id = $1 AND url = $3 RETURNING 1`, [clubProductId, url, sedd], db);
    if (!bytta.length) return null;
    const [forut] = await query<{ url: string; beskuren_url: string }>("SELECT url, beskuren_url FROM poc_ai_original WHERE slag = $1 AND club_product_id = $2 FOR UPDATE", [kind, clubProductId], db);
    const original = forut?.beskuren_url === sedd ? forut.url : sedd;
    await query(
      `INSERT INTO poc_ai_original (slag, club_product_id, url, beskuren_url) VALUES ($1, $2, $3, $4)
       ON CONFLICT (slag, club_product_id) DO UPDATE SET url = EXCLUDED.url, beskuren_url = EXCLUDED.beskuren_url, created_at = now()`,
      [kind, clubProductId, original, url],
      db,
    );
    return [sedd, ...(forut ? [forut.url] : [])];
  });
  if (!byttes) {
    await deleteFile(id);
    return "bytt";
  }
  for (const gammal of byttes) await slappFil(gammal);
  return url;
}

/** Ångrar beskärningen: produkten får tillbaka originalet. Svaren är desamma som ovan; null när det inte finns något original. */
export async function angraBeskarning(kind: PhotoKind, clubProductId: string, sedd: string): Promise<string | "bytt" | null> {
  const [rad] = await query<{ url: string }>(`SELECT url FROM ${TABELL[kind]} WHERE club_product_id = $1`, [clubProductId]);
  if (!rad) return null;
  if (rad.url !== sedd) return "bytt";
  const [o] = await query<{ url: string }>("SELECT url FROM poc_ai_original WHERE slag = $1 AND club_product_id = $2 AND beskuren_url = $3", [kind, clubProductId, sedd]);
  const fil = o ? FIL.exec(o.url)?.[1] : null;
  if (!o || !fil || !(await loadFile(fil))) return null;
  const bytta = await query(`UPDATE ${TABELL[kind]} SET url = $2, created_at = now() WHERE club_product_id = $1 AND url = $3 RETURNING 1`, [clubProductId, o.url, sedd]);
  if (!bytta.length) return "bytt";
  await glomOriginal(kind, clubProductId);
  await slappFil(sedd);
  return o.url;
}
