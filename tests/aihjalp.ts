import sharp from "sharp";
import { kontoNyckel, KAKA } from "@/lib/konto/kaka";
import { sattRoll, skapaAnvandare, skapaSession } from "@/lib/konto/repo";
import type { Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";
import { pocClub } from "@/lib/poc/build";
import { pocCatalog } from "@/lib/poc/catalog";
import { type ContentDraft, getDraft, modelCosts, type PhotoKind } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { deleteFile, saveFile } from "@/lib/store";

/** Gemensamt för testerna av AI-märkningen och klubbmaterialet: utkast med bilder som filer, utan något modellanrop. */

const filer: string[] = [];

export async function tomMaterial() {
  await modelCosts();
  await query("TRUNCATE design_events, designs, club_products, poc_content_drafts, poc_scene_photos, poc_garment_photos, poc_ai_original, poc_material_godkant, ai_markning, ai_anmalan CASCADE");
}
export async function stadaFiler() {
  for (const f of filer.splice(0)) await deleteFile(f);
}

/** En bild som en sparad fil: `fetchImage` läser den från disk, utan server. */
export async function bildfil(farg: string, w = 600, h = 900): Promise<string> {
  const { id, url } = await saveFile(await sharp({ create: { width: w, height: h, channels: 3, background: farg } }).jpeg({ quality: 90 }).toBuffer(), "jpg");
  filer.push(id);
  return url;
}

let n = 0;
/** En design med ett utkast för en påhittad klubb och `antal` produkter. */
export async function utkast(o: { bolag?: string; pris?: number; designId?: string; klubb?: string; antal?: number; till?: string[]; ai?: boolean } = {}): Promise<ContentDraft> {
  n++;
  const designId = o.designId ?? (await insertDesign({ name: `Retro ${n}`, source: { type: "ordmall", template: "kapsel" }, companyId: o.bolag ?? "craft" })).id;
  const klubb = o.klubb ?? `provklubben-${n}`;
  const products = [];
  const plagg = pocCatalog().filter((c) => c.kind === "plagg");
  for (let i = 0; i < (o.antal ?? 1); i++) {
    const sku = plagg[i]?.sku ?? `SKU-${n}-${i}`;
    const id = `cp-prov-${n}-${i}`;
    const mockupUrl = await bildfil(i % 2 ? "#224488" : "#DDDDDD", 800, 800);
    const pris = o.pris ?? 0;
    await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, mockup_url, spec, status) VALUES ($1, $2, $3, $4, 'plagg', $5, $6, $7, '{}', 'publicerad')", [id, designId, klubb, sku, `T-shirt ${i + 1}`, pris, mockupUrl]);
    products.push({ id, sku, title: `T-shirt ${i + 1}`, name: `t-shirt ${i + 1}`, priceSek: pris, mockupUrl });
  }
  const id = `ut-prov-${n}`;
  await query(
    "INSERT INTO poc_content_drafts (id, design_id, design_name, club_id, club_name, shop_url, products, texts, mail, ai) VALUES ($1, $2, 'Retro', $3, $4, 'https://exempel.se/klubb/prov', $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb)",
    [
      id,
      designId,
      klubb,
      (o.klubb && (await pocClub(o.klubb))?.name) || `Provklubben ${n} IF`,
      JSON.stringify(products),
      JSON.stringify({ instagram: "Nu finns kollektionen!", facebook: "Handla här: https://exempel.se/klubb/prov", newsletter: { subject: "Ny kollektion", body: "Hej!\n\nHandla här: https://exempel.se/klubb/prov" } }),
      JSON.stringify({ to: o.till ?? ["info@exempel.se"], subject: "Er kollektion", body: "Hej!\n\nVi har gjort färdigt material som ni gärna får använda.\n\nHälsningar\nCraft" }),
      o.ai ? JSON.stringify({ model: "gpt-5-mini", costSek: 0, at: new Date().toISOString() }) : null,
    ],
  );
  return (await getDraft(id, null))!;
}

/** En AI-bild för utkastets produkt, som om bildmodellen gjort den. */
export async function aiBild(draft: ContentDraft, kind: PhotoKind = "miljo", farg = "#77AA55", i = 0): Promise<string> {
  const url = await bildfil(farg, 1024, 1536);
  await query(
    `INSERT INTO ${kind === "miljo" ? "poc_scene_photos" : "poc_garment_photos"} (club_product_id, club_id, design_id, url, season, place, model) VALUES ($1, $2, $3, $4, '', '', 'prov')
     ON CONFLICT (club_product_id) DO UPDATE SET url = EXCLUDED.url, created_at = now()`,
    [draft.products[i].id, draft.clubId, draft.designId, url],
  );
  return url;
}

export const UTAN_SERVER = { origin: "http://127.0.0.1:9", cookie: "" };

/** Kakan för en inloggad användare med rollen i bolaget. */
export async function kaka(roll: Roll, bolag = "craft"): Promise<string> {
  const user = await skapaAnvandare({ email: `${roll}-${bolag}-${++n}@exempel.se`, name: `Prov ${roll}` });
  await sattRoll(user.id, bolag, roll);
  const s = await skapaSession(user.id, "prov", bolag);
  return `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}`;
}
