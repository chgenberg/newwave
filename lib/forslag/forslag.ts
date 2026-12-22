import { VisaFel } from "@/lib/fel";
import { kontoNyckel } from "@/lib/konto/kaka";
import { lasSignerad, signera } from "@/lib/konto/token";
import type { Insyn } from "@/lib/b2b/insyn";
import { type SortimentRad, sortiment } from "@/lib/b2b/order";
import { SITE } from "@/lib/newwave/site";
import { newId, query } from "@/lib/poc/db";
import { klubbenFor } from "@/lib/salj/bild";
import { saljTexter } from "@/lib/salj/texter";
import { sprakFor } from "@/lib/sprak";
import { type Forslagsvara, klubbarnasUnderlag, mockupUnderlag, type Prisslag, type Underlag } from "@/lib/salj/underlag";

/**
 * Säljarens förslag (krav 14.3): ett urval ur klubbens godkända sortiment, med bolagets priser och ett meddelande.
 * Kunden ser det på en signerad länk utan inloggning (30 dagar) och kan ladda ner det som PDF. Priserna räknas när
 * förslaget visas, så att de alltid stämmer med prislistan. Det är bolagets prislista som visas, aldrig den egna
 * prislistan för partnern som gjorde förslaget (lib/b2b/kundpris.ts), och priserna går att utelämna.
 *
 * Ett förslag till någon som inte har några produkter än har mockuper i stället (`varor`, ./nykund.ts). De är bara ett
 * förslag: de blir klubbprodukter först när någon gör en klubbkollektion av dem i flödet, med samma granskning som annars.
 */

/** Det som valdes när mockuperna gjordes: mallarna, de sparade designerna och artiklarna. */
export type Forslagsval = { mallar: string[]; designer: string[]; skus: string[]; /** Plaggets färg per artikel, när någon valt den; annars den där trycket syns bäst. */ farger?: Record<string, string> };
export type Forslag = {
  id: string;
  companyId: string;
  clubId: string;
  clubName: string;
  skapadAv: string;
  saljare: string;
  epost: string;
  rubrik: string;
  meddelande: string;
  produkter: string[];
  visaPriser: boolean;
  /** Företaget den som gjorde förslaget hör till. */
  kundId: string | null;
  /** Ett utkast är inte skickat: länken fungerar inte än. */
  lage: "utkast" | "skickat";
  /** Mockuperna, i ett förslag till någon som inte har några produkter. */
  varor: Forslagsvara[] | null;
  val: Forslagsval | null;
  /** Den nya kunden (./nykund.ts), när förslaget inte är till en klubb i registret. */
  nyKund: string | null;
  aterkallad: boolean;
  kollektionAt?: string;
  /** Klubben har publicerade produkter sedan förslaget öppnades i flödet. Innan dess är kollektionen bara påbörjad. */
  kollektionKlar: boolean;
  visadAt?: string;
  visningar: number;
  createdAt: string;
};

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
  epost: String(r.epost ?? ""),
  kundId: (r.kund_id as string | null) ?? null,
  lage: r.lage === "utkast" ? "utkast" : "skickat",
  varor: Array.isArray(r.varor) ? (r.varor as Forslagsvara[]) : null,
  val: (r.val as Forslagsval | null) ?? null,
  nyKund: (r.customer_id as string | null) ?? null,
  aterkallad: Boolean(r.aterkallad_at),
  ...(r.kollektion_at ? { kollektionAt: new Date(r.kollektion_at as string).toISOString() } : {}),
  kollektionKlar: r.kollektion_klar === true,
  ...(r.visad_at ? { visadAt: new Date(r.visad_at as string).toISOString() } : {}),
  visningar: Number(r.visningar ?? 0),
  createdAt: new Date(r.created_at as string).toISOString(),
});

const FALT = `p.*, (p.kollektion_at IS NOT NULL AND EXISTS (SELECT 1 FROM club_products cp JOIN designs d ON d.id = cp.design_id
  WHERE d.company_id = p.company_id AND cp.status = 'publicerad' AND cp.created_at >= p.kollektion_at
    AND cp.club_id = coalesce((SELECT k.klubb_id FROM proposal_customers k WHERE k.id = p.customer_id), p.club_id))) AS kollektion_klar`;

/** Ett nytt förslag: bara produkter ur klubbens sortiment i bolaget tas med. */
export async function skapaForslag(f: { companyId: string; clubId: string; skapadAv: string; saljare: string; rubrik: string; meddelande?: string; produkter: string[]; visaPriser?: boolean; kundId?: string | null; epost?: string }): Promise<Forslag> {
  const s = await sortiment(f.companyId, f.clubId);
  const finns = new Set(s.map((r) => r.clubProductId));
  const produkter = [...new Set(f.produkter)].filter((p) => finns.has(p)).slice(0, 60);
  if (!produkter.length) throw new VisaFel("Välj minst en produkt ur klubbens sortiment.");
  const clubName = (await query<{ n: string }>("SELECT coalesce(spec->'club'->>'name', club_id) AS n FROM club_products WHERE id = $1", [produkter[0]]))[0]?.n ?? f.clubId;
  const [r] = await query(
    "INSERT INTO proposals (id, company_id, club_id, club_name, skapad_av, saljare, rubrik, meddelande, produkter, visa_priser, kund_id, epost) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *",
    [newId("fs"), f.companyId, f.clubId, clubName, f.skapadAv, f.saljare.slice(0, 120), f.rubrik.trim().slice(0, 120) || saljTexter(sprakFor((await klubbenFor(f.clubId))?.land)).forslagRubrik(clubName).slice(0, 120), (f.meddelande ?? "").trim().slice(0, 4000), produkter, f.visaPriser !== false, f.kundId ?? null, (f.epost ?? "").slice(0, 200)],
  );
  return till(r);
}

/**
 * De senaste förslagen. Med klubbspärr bara för egna klubbar, och för en partner bara dess egna och företagets (som
 * ordrarna, lib/b2b/insyn.ts). Ett förslag till en ny kund ser bara den som gjorde det, dess företag och personalen.
 */
export async function listaForslag(f: { companyId: string; insyn?: Insyn; limit?: number }): Promise<Forslag[]> {
  const rader = await query(
    `SELECT ${FALT} FROM proposals p WHERE company_id = $1 AND ($2::text[] IS NULL OR (CASE WHEN customer_id IS NULL THEN club_id = ANY($2) AND ($3::text = 'saljare' OR skapad_av = $4 OR kund_id = $5) ELSE skapad_av = $4 OR kund_id = $5 END))
     ORDER BY created_at DESC LIMIT ${Math.min(Math.max(f.limit ?? 100, 1), 500)}`,
    [f.companyId, f.insyn?.klubbar ?? null, f.insyn?.roll ?? null, f.insyn?.userId ?? null, f.insyn?.kundId ?? null],
  );
  return rader.map(till);
}

/** Får den med `insyn` se förslaget? Samma regler som listan. */
export function farForslag(f: Pick<Forslag, "clubId" | "skapadAv" | "kundId" | "nyKund">, insyn: Insyn | undefined): boolean {
  if (!insyn) return true;
  const egen = f.skapadAv === insyn.userId || Boolean(f.kundId && f.kundId === insyn.kundId);
  return f.nyKund ? egen : insyn.klubbar.includes(f.clubId) && (insyn.roll === "saljare" || egen);
}

export async function hamtaForslag(id: string): Promise<Forslag | null> {
  const [r] = await query(`SELECT ${FALT} FROM proposals p WHERE p.id = $1`, [id]);
  return r ? till(r) : null;
}

/** Förslaget med sortimentets rader (bild, namn, pris, minsta antal) i förslagets ordning. */
export async function forslagetsRader(f: Forslag): Promise<SortimentRad[]> {
  const s = new Map((await sortiment(f.companyId, f.clubId)).map((r) => [r.clubProductId, r]));
  return f.produkter.flatMap((id) => (s.has(id) ? [f.visaPriser ? s.get(id)! : { ...s.get(id)!, pris: null }] : []));
}

/** Förslagets innehåll för sidan, PDF:en och presentationen: mockuperna, eller klubbens produkter, med bolagets prislista. */
export async function forslagetsUnderlag(f: Forslag, avsandare: { namn: string; epost: string }, pris?: Prisslag, valda?: ReadonlySet<string>): Promise<Underlag> {
  // Priserna som inte visas i förslaget visas inte heller i det som görs av det. Ett förslag har bara prislistans priser,
  // så något annat val än dem ger inga: prislistan kräver en egen rätt (lib/salj/atkomst.ts `tillatetPris`).
  const prisslag: Prisslag = f.visaPriser && (pris ?? "lista") === "lista" ? "lista" : "inga";
  // Kunden pratar med säljaren som gjorde förslaget. Äldre förslag har ingen adress: då gäller bolagets kontakt.
  const fran = f.epost ? { namn: f.saljare, epost: f.epost, egen: true } : avsandare;
  if (!f.varor) return klubbarnasUnderlag(f.companyId, [{ id: f.clubId, produkter: f.produkter }], prisslag, fran, valda);
  return mockupUnderlag(f.companyId, { klubb: f.clubId, namn: f.clubName, ...(f.nyKund ? { profil: await kundensProfil(f.nyKund) } : {}), varor: f.varor, prisslag }, fran);
}
const kundensProfil = async (id: string) => (await query<{ profil: string | null }>("SELECT profil FROM proposal_customers WHERE id = $1", [id]))[0]?.profil ?? undefined;

/** Ändrar ett förslag: texterna, priserna och, i ett utkast, vilka mockuper som är med. `skicka` gör utkastet klart att dela. */
export async function andraForslag(f: Forslag, a: { rubrik?: string; meddelande?: string; visaPriser?: boolean; varor?: string[]; skicka?: boolean }): Promise<Forslag> {
  const varor = f.varor && f.lage === "utkast" && a.varor ? f.varor.filter((v) => a.varor!.includes(v.id)) : null;
  if (varor && !varor.length) throw new VisaFel("Välj minst en produkt.");
  const [r] = await query(
    `UPDATE proposals p SET rubrik = coalesce($2, rubrik), meddelande = coalesce($3, meddelande), visa_priser = coalesce($4, visa_priser), varor = coalesce($5::jsonb, varor), lage = CASE WHEN $6 THEN 'skickat' ELSE lage END WHERE id = $1 RETURNING ${FALT}`,
    [f.id, a.rubrik?.trim().slice(0, 120) || null, a.meddelande === undefined ? null : a.meddelande.trim().slice(0, 4000), a.visaPriser ?? null, varor ? JSON.stringify(varor) : null, a.skicka === true],
  );
  if (!r) throw new VisaFel("Förslaget finns inte längre.");
  return till(r);
}

/** Stänger av länken till förslaget, eller öppnar den igen. */
export async function aterkallaForslag(id: string, av: boolean): Promise<void> {
  await query("UPDATE proposals SET aterkallad_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id = $1", [id, av]);
}

export async function taBortForslag(id: string): Promise<void> {
  await query("DELETE FROM sales_docs WHERE proposal_id = $1", [id]);
  await query("DELETE FROM proposals WHERE id = $1", [id]);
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

/** Bildernas länk för den som är inloggad och har rätt till förslaget: den gäller också ett utkast. Samma adress i sex timmar. */
export function forslagsvisning(id: string, nu = Date.now()): string {
  const sex = 6 * 3_600_000;
  return signera(nyckel(), { v: id }, (Math.floor(nu / sex) + 2) * sex);
}
/** Förslaget vars bilder länken visar: kundens länk, eller den inloggades. */
export async function forslagForBild(token: string): Promise<Forslag | null> {
  const d = lasSignerad<{ v?: unknown }>(nyckel(), token);
  return typeof d?.v === "string" ? hamtaForslag(d.v) : oppnaForslag(token);
}

/** Förslaget som kundens länk ger: null när länken har gått ut, är återkallad eller förslaget inte är skickat. */
export async function oppnaForslag(token: string): Promise<Forslag | null> {
  const id = lasForslag(token);
  const f = id ? await hamtaForslag(id) : null;
  return f && f.lage === "skickat" && !f.aterkallad ? f : null;
}
