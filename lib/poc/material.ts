import { kontoNyckel } from "@/lib/konto/kaka";
import { lasSignerad, signera } from "@/lib/konto/token";
import { SITE } from "@/lib/newwave/site";
import { query } from "./db";

export { MATERIAL_SCHEMA } from "./materialSchema";

/**
 * Klubbmaterialets godkännande och delning (New Waves krav 8.4). Varje format i en klubbs material (bildformaten i
 * MEDIA_FORMAT, nyhetsbrevet och texterna) godkänns för sig. Delningslänken är signerad och gäller en tid; den visar
 * bara det som är godkänt, så att klubben (som inte har någon inloggning) aldrig ser ett utkast.
 */


/** Formaten som godkänns: bildformaten och de två textdelarna. */
export const GODKANN_FORMAT = ["story", "inlagg", "kvadrat", "banner", "affisch", "saljblad", "nyhetsbrev", "texter"] as const;
export type GodkannFormat = (typeof GODKANN_FORMAT)[number];
export const isGodkannFormat = (v: unknown): v is GodkannFormat => GODKANN_FORMAT.includes(v as GodkannFormat);

export async function godkannMaterial(draftId: string, format: GodkannFormat, anvandare: string) {
  await query("INSERT INTO poc_material_godkant (draft_id, format, approved_by) VALUES ($1, $2, $3) ON CONFLICT (draft_id, format) DO UPDATE SET approved_by = $3, approved_at = now()", [draftId, format, anvandare]);
}

export async function aterkallaMaterial(draftId: string, format: GodkannFormat) {
  await query("DELETE FROM poc_material_godkant WHERE draft_id = $1 AND format = $2", [draftId, format]);
}

/** Det godkända per utkast: formatet och när. */
export async function godkantMaterial(draftIds: string[]): Promise<Map<string, Map<GodkannFormat, string>>> {
  const ut = new Map<string, Map<GodkannFormat, string>>();
  if (!draftIds.length) return ut;
  const rader = await query<{ draft_id: string; format: GodkannFormat; approved_at: Date }>("SELECT draft_id, format, approved_at FROM poc_material_godkant WHERE draft_id = ANY($1::text[])", [draftIds]);
  for (const r of rader) {
    if (!ut.has(r.draft_id)) ut.set(r.draft_id, new Map());
    ut.get(r.draft_id)!.set(r.format, new Date(r.approved_at).toISOString());
  }
  return ut;
}

/** Signeringen hålls isär från inloggningens kakor, så att en delningslänk aldrig kan användas som något annat. */
const nyckel = () => `${kontoNyckel()}:material`;
const DAGAR = 30;

/** Delningslänken till klubbens material: gäller i 30 dagar. */
export function delningslank(draftId: string, nu = Date.now()) {
  const token = signera(nyckel(), { m: draftId }, nu + DAGAR * 24 * 60 * 60 * 1000);
  return { url: `${SITE}/material/${token}`, token, utgar: new Date(nu + DAGAR * 24 * 60 * 60 * 1000).toISOString() };
}

/** Utkastets id ur en delningslänk, eller null om den är fel eller har gått ut. */
export function lasDelning(token: string, nu = Date.now()): string | null {
  const d = lasSignerad<{ m?: unknown }>(nyckel(), token, nu);
  return typeof d?.m === "string" ? d.m : null;
}
