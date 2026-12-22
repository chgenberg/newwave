import { createHash } from "node:crypto";
import sharp from "sharp";
import { query } from "@/lib/poc/db";
import type { EgetFoto, Ruta } from "./typer";

/**
 * Fotona på de egna produkterna. De sparas i databasen, kvadratiska på vit botten, med produktens ruta uppmätt i
 * bilden: ytorna ritas i andelar av den, så att de ligger rätt också när fotona är olika beskurna.
 */

export const MAX_FOTO = 15_000_000;
const SIDA = 1800;
const MINST = 400;
/** Så mycket får en bildpunkt skilja sig från bottnen innan den räknas som produkt. */
const SKILJER = 12;

const typ = (b: Buffer) => (b.subarray(0, 4).toString("latin1") === "\x89PNG" ? "png" : b[0] === 0xff && b[1] === 0xd8 ? "jpeg" : b.subarray(8, 12).toString("latin1") === "WEBP" ? "webp" : null);

/** Produktens ruta i den kvadratiska bilden: det som skiljer sig från en jämn botten. Utan jämn botten: hela fotot. */
async function mat(kvadrat: Buffer, foto: Ruta): Promise<Ruta> {
  const S = 600;
  const { data } = await sharp(kvadrat).resize(S, S, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [x0, y0, x1, y1] = [Math.round(foto.x * S) + 2, Math.round(foto.y * S) + 2, Math.round((foto.x + foto.w) * S) - 3, Math.round((foto.y + foto.h) * S) - 3];
  const at = (x: number, y: number) => [0, 1, 2].map((k) => data[(y * S + x) * 3 + k]);
  const horn = [at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1)];
  const botten = [0, 1, 2].map((k) => horn.reduce((s, h) => s + h[k], 0) / 4);
  const ojamn = horn.some((h) => h.some((v, k) => Math.abs(v - botten[k]) > SKILJER));
  if (ojamn) return foto;
  // En rad eller kolumn hör till produkten när den har fler än några enstaka punkter: brus och damm räknas inte.
  const [rader, kolumner] = [new Array<number>(S).fill(0), new Array<number>(S).fill(0)];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (at(x, y).some((v, k) => Math.abs(v - botten[k]) > SKILJER)) {
        rader[y]++;
        kolumner[x]++;
      }
  const spann = (v: number[]) => [v.findIndex((n) => n > 2), v.length - 1 - [...v].reverse().findIndex((n) => n > 2)];
  const [[ra, rb], [ka, kb]] = [spann(rader), spann(kolumner)];
  if (ra < 0 || ka < 0 || rb - ra < S * 0.05 || kb - ka < S * 0.05) return foto;
  const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
  return { x: r4(ka / S), y: r4(ra / S), w: r4((kb - ka + 1) / S), h: r4((rb - ra + 1) / S) };
}

/** Sparar ett uppladdat foto (PNG, JPG eller WEBP). Samma fil två gånger blir ett foto. */
export async function sparaFoto(companyId: string, bytes: Buffer, vem: string): Promise<EgetFoto | { fel: string }> {
  if (!bytes.length) return { fel: "Välj ett foto." };
  if (bytes.length > MAX_FOTO) return { fel: "Fotot är för stort – högst 15 MB." };
  if (!typ(bytes)) return { fel: "Fotot ska vara PNG, JPG eller WEBP." };
  const id = createHash("sha256").update(companyId).update(bytes).digest("hex").slice(0, 32);
  const [finns] = await query<{ ruta: Ruta }>("SELECT ruta FROM egna_produkt_foton WHERE id = $1 AND company_id = $2", [id, companyId]);
  if (finns) return { id, ruta: finns.ruta };
  let kvadrat: Buffer;
  let inne: Ruta;
  try {
    const liten = await sharp(bytes, { limitInputPixels: 80_000_000 }).rotate().flatten({ background: "#ffffff" }).resize(SIDA, SIDA, { fit: "inside", withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = liten.info;
    if (Math.max(w, h) < MINST) return { fel: `Fotot är för litet – minst ${MINST} bildpunkter på längsta sidan.` };
    const sida = Math.max(w, h);
    const [l, t] = [Math.floor((sida - w) / 2), Math.floor((sida - h) / 2)];
    kvadrat = await sharp(liten.data)
      .extend({ left: l, right: sida - w - l, top: t, bottom: sida - h - t, background: "#ffffff" })
      .toColourspace("srgb")
      .jpeg({ quality: 90 })
      .toBuffer();
    inne = { x: l / sida, y: t / sida, w: w / sida, h: h / sida };
  } catch {
    return { fel: "Fotot går inte att läsa." };
  }
  const ruta = await mat(kvadrat, inne);
  const meta = await sharp(kvadrat).metadata();
  await query("INSERT INTO egna_produkt_foton (id, company_id, data, sida, ruta, uppladdad_av) VALUES ($1, $2, $3, $4, $5::jsonb, $6) ON CONFLICT (id) DO NOTHING", [id, companyId, kvadrat, meta.width, JSON.stringify(ruta), vem]);
  return { id, ruta };
}

const minne = new Map<string, Promise<{ data: Buffer; companyId: string } | null>>();

/** Fotot som det sparades. Ett foto ändras aldrig, så de senaste hålls i minnet. */
export function lasFoto(id: string): Promise<{ data: Buffer; companyId: string } | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return Promise.resolve(null);
  let hit = minne.get(id);
  if (!hit) {
    hit = query<{ data: Buffer; company_id: string }>("SELECT data, company_id FROM egna_produkt_foton WHERE id = $1", [id]).then(([r]) => (r ? { data: r.data, companyId: r.company_id } : null));
    minne.set(id, hit);
    if (minne.size > 24) minne.delete(minne.keys().next().value!);
    hit.then((r) => r || minne.delete(id)).catch(() => minne.delete(id));
  }
  return hit;
}
