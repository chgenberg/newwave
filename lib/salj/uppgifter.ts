import { query } from "@/lib/poc/db";
import type { Sprak } from "@/lib/sprak";

/**
 * Uppgifterna som står i bolagets säljmaterial och presentationer (krav 8.1): kontakten, leveranstiden och villkoren på
 * tyska. De svenska villkoren och minsta antalet är beställningarnas egna (lib/b2b/order.ts `villkor`), så att
 * säljbladet alltid säger samma sak som ordern. Det som inte är ifyllt utelämnas i materialet.
 */
export type Uppgifter = { kontakt: string; epost: string; telefon: string; leveranstid: string; leveranstidDe: string; villkorDe: string };
const TOM: Uppgifter = { kontakt: "", epost: "", telefon: "", leveranstid: "", leveranstidDe: "", villkorDe: "" };

export async function uppgifter(companyId: string): Promise<Uppgifter> {
  const [r] = await query<Record<string, string>>("SELECT kontakt, epost, telefon, leveranstid, leveranstid_de, villkor_de FROM sales_settings WHERE company_id = $1", [companyId]);
  return r ? { kontakt: r.kontakt, epost: r.epost, telefon: r.telefon, leveranstid: r.leveranstid, leveranstidDe: r.leveranstid_de, villkorDe: r.villkor_de } : TOM;
}

export async function sparaUppgifter(companyId: string, u: Uppgifter, userId: string): Promise<void> {
  const t = (v: string, max: number) => v.trim().slice(0, max);
  await query(
    `INSERT INTO sales_settings (company_id, kontakt, epost, telefon, leveranstid, leveranstid_de, villkor_de, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (company_id) DO UPDATE SET kontakt = $2, epost = $3, telefon = $4, leveranstid = $5, leveranstid_de = $6, villkor_de = $7, updated_by = $8, updated_at = now()`,
    [companyId, t(u.kontakt, 120), t(u.epost, 200), t(u.telefon, 60), t(u.leveranstid, 200), t(u.leveranstidDe, 200), t(u.villkorDe, 2000), userId],
  );
}

export const leveranstiden = (u: Uppgifter, sprak: Sprak) => (sprak === "de" ? u.leveranstidDe : u.leveranstid);
