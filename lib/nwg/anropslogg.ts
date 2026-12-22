import { AsyncLocalStorage } from "node:async_hooks";
import { query } from "@/lib/poc/db";

/**
 * Loggen över anropen till New Wave: tid, metod, väg, svarskod, hur länge det tog, deras korrelations-id när svaret
 * har ett, och vem eller vad som startade anropet. Aldrig nycklar, token, huvuden eller innehållet i ett anrop.
 *
 * Anropen till API:et och inloggningstjänsten loggas alltid, bilderna från bildvärden bara när något gick fel – de är
 * många och säger inget om kopplingen. Raderna gallras efter `NWG_LOGG_DAGAR` dagar (90 utan variabeln).
 *
 * Loggen får aldrig stoppa ett anrop: går raden inte att spara står det i serverns logg.
 */

export type LoggMal = "api" | "token" | "bild";

/** Varför och för vem anropet görs. Följer med ner till klienten utan att varje funktion behöver bära det. */
export type Sammanhang = { vem?: string; anledning?: string; companyId?: string; clubProductId?: string };

const lager = new AsyncLocalStorage<Sammanhang>();
/** Kör `arbete` så att anropen i det loggas med sammanhanget; det som redan är satt utanför behålls. */
export const iSammanhang = <T>(s: Sammanhang, arbete: () => Promise<T>): Promise<T> => lager.run({ ...lager.getStore(), ...s }, arbete);

/** Rubrikerna där ett korrelations-id brukar stå. */
const KORRELATION = ["x-correlation-id", "correlation-id", "x-request-id", "request-id", "x-ms-request-id", "traceparent", "x-amzn-trace-id", "cf-ray"];
export function korrelationUr(h: Headers): string | null {
  for (const k of KORRELATION) {
    const v = h.get(k)?.trim();
    if (v) return v.replace(/[^\x21-\x7e]/g, "").slice(0, 200) || null;
  }
  return null;
}

/** Dagarna som raderna sparas. */
export const loggDagar = () => {
  const n = Number(process.env.NWG_LOGG_DAGAR);
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 3650) : 90;
};

/** Vägen utan värd. En nyckel i frågetecknet skulle aldrig stå där, men skrivs ändå aldrig ut. */
export function vagUr(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/key|secret|token|password|sig|code/i.test(k)) u.searchParams.set(k, "***");
    return `${u.pathname}${u.search}`.slice(0, 500);
  } catch {
    return "";
  }
}

/** Raderna skrivs en i taget, så att loggen står i den ordning svaren kom även när databasen är långsam. */
let skrivs: Promise<unknown> = Promise.resolve();
/** När raderna som är på väg är skrivna. */
export const loggenSkriven = async (): Promise<void> => void (await skrivs);

export function loggaAnrop(r: { mal: LoggMal; metod: string; url: string; status?: number; ms: number; korrelation?: string | null; fel?: string }): void {
  if (r.mal === "bild" && !r.fel && r.status !== undefined && r.status < 400) return;
  const s = lager.getStore();
  const varden = [
    // Tiden är när svaret kom, inte när raden blev skriven.
    new Date(),
    r.mal,
    r.metod,
    vagUr(r.url),
    r.status ?? null,
    Math.max(0, Math.round(r.ms)),
    r.korrelation ?? null,
    s?.anledning ?? null,
    s?.vem ?? null,
    s?.companyId ?? null,
    s?.clubProductId ?? null,
    r.fel?.slice(0, 300) ?? null,
  ];
  skrivs = skrivs
    .then(() => query("INSERT INTO nwg_anrop (at, mal, metod, vag, status, ms, korrelation, anledning, vem, company_id, club_product_id, fel) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)", varden))
    .catch((e) => console.error("nwg/anropslogg", e instanceof Error ? e.message : e));
}

/** Gallrar rader som är äldre än lagringstiden. */
export async function rensaAnropslogg(): Promise<number> {
  return (await query("DELETE FROM nwg_anrop WHERE at < now() - make_interval(days => $1) RETURNING id", [loggDagar()])).length;
}

export type AnropsRad = { id: string; at: string; mal: LoggMal; metod: string; vag: string; status: number | null; ms: number; korrelation: string | null; anledning: string | null; vem: string | null; clubProductId: string | null; fel: string | null };
export type AnropsUrval = "alla" | "fel" | "skrivande";
export type AnropsFilter = { urval?: AnropsUrval; sok?: string; dagar?: number };

/**
 * Bolagets rader och de som gäller hela kopplingen (token, katalogen, sortimentet). Raderna som hör till ett annat
 * bolags produkter visas aldrig.
 */
const VILLKOR = `(company_id IS NULL OR company_id = $1)
  AND ($2 <> 'fel' OR status IS NULL OR status >= 400) AND ($2 <> 'skrivande' OR (metod <> 'GET' AND mal = 'api'))
  AND ($3 = '' OR position(lower($3) in lower(concat_ws(' ', vag, status::text, korrelation, anledning, vem, club_product_id, fel))) > 0)
  AND at > now() - make_interval(days => $4)`;
const params = (bolag: string, f: AnropsFilter) => [bolag, f.urval ?? "alla", (f.sok ?? "").trim().slice(0, 100), Math.min(Math.max(1, Math.floor(f.dagar ?? loggDagar())), 3650)];

const tillRad = (r: Record<string, unknown>): AnropsRad => ({
  id: String(r.id),
  at: new Date(r.at as Date).toISOString(),
  mal: r.mal as LoggMal,
  metod: String(r.metod),
  vag: String(r.vag),
  status: r.status === null ? null : Number(r.status),
  ms: Number(r.ms),
  korrelation: (r.korrelation as string | null) ?? null,
  anledning: (r.anledning as string | null) ?? null,
  vem: (r.vem as string | null) ?? null,
  clubProductId: (r.club_product_id as string | null) ?? null,
  fel: (r.fel as string | null) ?? null,
});

/** Raderna, de senaste först. `fore` är id:t på den sista raden på förra sidan. */
export async function anropslogg(bolag: string, f: AnropsFilter & { fore?: string; limit?: number } = {}): Promise<{ rader: AnropsRad[]; antal: number; fel: number }> {
  const p = params(bolag, f);
  const fore = /^\d{1,18}$/.test(f.fore ?? "") ? f.fore : null;
  const [rader, [summa]] = await Promise.all([
    query(`SELECT * FROM nwg_anrop WHERE ${VILLKOR} AND ($5::bigint IS NULL OR id < $5) ORDER BY id DESC LIMIT $6`, [...p, fore, Math.min(Math.max(1, f.limit ?? 50), 5000)]),
    query<{ antal: number; fel: number }>(`SELECT count(*)::int AS antal, (count(*) FILTER (WHERE status IS NULL OR status >= 400))::int AS fel FROM nwg_anrop WHERE ${VILLKOR}`, p),
  ]);
  return { rader: rader.map(tillRad), antal: summa.antal, fel: summa.fel };
}

const cell = (v: unknown) => {
  // Ett värde som börjar som en formel ska inte räknas ut av kalkylprogrammet.
  const s = String(v ?? "").replace(/^([=+\-@\t\r])/, "'$1");
  return /[";\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export function anropsCsv(rader: AnropsRad[]): string {
  const huvud = ["Tid", "Mål", "Metod", "Väg", "Svarskod", "Millisekunder", "Korrelations-id", "Anledning", "Startat av", "Produkt", "Fel"];
  return `\ufeff${[huvud, ...rader.map((r) => [r.at, r.mal, r.metod, r.vag, r.status ?? "", r.ms, r.korrelation, r.anledning, r.vem, r.clubProductId, r.fel])].map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
}
