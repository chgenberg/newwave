import { kontoNyckel } from "@/lib/konto/kaka";
import { lasSignerad, signera } from "@/lib/konto/token";
import type { Insyn } from "@/lib/b2b/insyn";
import { type SortimentRad, sortiment } from "@/lib/b2b/order";
import { SITE } from "@/lib/newwave/site";
import { newId, query } from "@/lib/poc/db";

/**
 * Säljarens förslag (krav 14.3): ett urval ur klubbens godkända sortiment, med bolagets priser och ett meddelande.
 * Kunden ser det på en signerad länk utan inloggning (30 dagar) och kan ladda ner det som PDF. Priserna räknas när
 * förslaget visas, så att de alltid stämmer med prislistan. Det är bolagets prislista som visas, aldrig den egna
 * prislistan för partnern som gjorde förslaget (lib/b2b/kundpris.ts), och priserna går att utelämna.
 */

export type Forslag = { id: string; companyId: string; clubId: string; clubName: string; skapadAv: string; saljare: string; rubrik: string; meddelande: string; produkter: string[]; visaPriser: boolean; visadAt?: string; visningar: number; createdAt: string };

const till = (r: Record<string, unknown>): Forslag => ({
  id: String(r.id),
  companyId: String(r.company_id),
  clubId: String(r.club_id),
  clubName: String(r.club_name),
  skapadAv: String(r.skapad_av),
  saljare: String(r.saljare),
  rubrik: String(r.rubrik),
  meddelande: String(r.meddelande ?? ""),
  produkter: (r.produkter as string[]) ?? [],
  visaPriser: r.visa_priser !== false,
  ...(r.visad_at ? { visadAt: new Date(r.visad_at as string).toISOString() } : {}),
  visningar: Number(r.visningar ?? 0),
  createdAt: new Date(r.created_at as string).toISOString(),
});

/** Ett nytt förslag: bara produkter ur klubbens sortiment i bolaget tas med. */
export async function skapaForslag(f: { companyId: string; clubId: string; skapadAv: string; saljare: string; rubrik: string; meddelande?: string; produkter: string[]; visaPriser?: boolean; kundId?: string | null }): Promise<Forslag> {
  const s = await sortiment(f.companyId, f.clubId);
  const finns = new Set(s.map((r) => r.clubProductId));
  const produkter = [...new Set(f.produkter)].filter((p) => finns.has(p)).slice(0, 60);
  if (!produkter.length) throw new Error("Välj minst en produkt ur klubbens sortiment.");
  const clubName = (await query<{ n: string }>("SELECT coalesce(spec->'club'->>'name', club_id) AS n FROM club_products WHERE id = $1", [produkter[0]]))[0]?.n ?? f.clubId;
  const [r] = await query(
    "INSERT INTO proposals (id, company_id, club_id, club_name, skapad_av, saljare, rubrik, meddelande, produkter, visa_priser, kund_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *",
    [newId("fs"), f.companyId, f.clubId, clubName, f.skapadAv, f.saljare.slice(0, 120), f.rubrik.trim().slice(0, 120) || `Förslag till ${clubName}`, (f.meddelande ?? "").trim().slice(0, 4000), produkter, f.visaPriser !== false, f.kundId ?? null],
  );
  return till(r);
}

/** De senaste förslagen. Med klubbspärr bara för egna klubbar, och för en partner bara dess egna och företagets (som ordrarna, lib/b2b/insyn.ts). */
export async function listaForslag(f: { companyId: string; insyn?: Insyn; limit?: number }): Promise<Forslag[]> {
  const rader = await query(
    `SELECT * FROM proposals WHERE company_id = $1 AND ($2::text[] IS NULL OR club_id = ANY($2)) AND ($3::text IS NULL OR $3 = 'saljare' OR skapad_av = $4 OR kund_id = $5) ORDER BY created_at DESC LIMIT ${Math.min(Math.max(f.limit ?? 100, 1), 500)}`,
    [f.companyId, f.insyn?.klubbar ?? null, f.insyn?.roll ?? null, f.insyn?.userId ?? null, f.insyn?.kundId ?? null],
  );
  return rader.map(till);
}

export async function hamtaForslag(id: string): Promise<Forslag | null> {
  const [r] = await query("SELECT * FROM proposals WHERE id = $1", [id]);
  return r ? till(r) : null;
}

/** Förslaget med sortimentets rader (bild, namn, pris, minsta antal) i förslagets ordning. */
export async function forslagetsRader(f: Forslag): Promise<SortimentRad[]> {
  const s = new Map((await sortiment(f.companyId, f.clubId)).map((r) => [r.clubProductId, r]));
  return f.produkter.flatMap((id) => (s.has(id) ? [f.visaPriser ? s.get(id)! : { ...s.get(id)!, pris: null }] : []));
}

export async function markeraVisat(id: string) {
  await query("UPDATE proposals SET visningar = visningar + 1, visad_at = now() WHERE id = $1", [id]);
}

/** Signeringen hålls isär från inloggningens och materialets. */
const nyckel = () => `${kontoNyckel()}:forslag`;
const DAGAR = 30;

export function forslagslank(id: string, nu = Date.now()) {
  const token = signera(nyckel(), { f: id }, nu + DAGAR * 86_400_000);
  return { url: `${SITE}/forslag/${token}`, token };
}

export function lasForslag(token: string, nu = Date.now()): string | null {
  const d = lasSignerad<{ f?: unknown }>(nyckel(), token, nu);
  return typeof d?.f === "string" ? d.f : null;
}
