import { query } from "@/lib/poc/db";
import type { Bolag } from "@/lib/poc/store";
import { doldEgenSql, type Kategori, kategoriSql } from "./kategori";

/**
 * Dashboardens siffror (New Waves krav 13): ordrar, försäljning och de mest beställda produkterna för en period, med
 * jämförelsen mot perioden innan, och klubbarna som har en shop men inga ordrar (försäljningsmöjligheter, 13.4).
 * Filter på bolag, klubb, kategori och artikel. Avbrutna ordrar räknas inte. Underlaget är ordrarna som kommit in till
 * Next Wave; ordrar från New Waves egna system läggs till när de levererar dem (13.6).
 */

export type Period = { fran: Date; till: Date };
export type DashFilter = { bolag: Bolag; period: Period; clubId?: string; kategori?: Kategori; sku?: string };

export type Nyckeltal = { ordrar: number; forsaljning: number; antal: number; snittorder: number; klubbarMedOrder: number; aktivaKlubbar: number; publiceradeArtiklar: number };
export type Dashboard = {
  nu: Nyckeltal;
  fore: Nyckeltal;
  /** Per dag, eller per vecka när perioden är längre än tre månader. */
  serie: { fran: string; ordrar: number; forsaljning: number }[];
  steg: "dag" | "vecka";
  toppProdukter: { sku: string; title: string; kategori: Kategori; antal: number; forsaljning: number }[];
  toppKlubbar: { clubId: string; clubName: string; ordrar: number; forsaljning: number }[];
  mojligheter: { clubId: string; clubName: string; publicerade: number }[];
};

const DAG = 86_400_000;
const TZ = "Europe/Stockholm";

/** Midnatt svensk tid den dagen (YYYY-MM-DD), som perioderna börjar och slutar på. */
export function svenskMidnatt(dag: string): Date {
  const utc = new Date(`${dag}T00:00:00Z`);
  const del = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "shortOffset" }).formatToParts(utc).find((p) => p.type === "timeZoneName")?.value ?? "GMT+1";
  const tim = Number(/GMT([+-]\d+)/.exec(del)?.[1] ?? 1);
  return new Date(utc.getTime() - tim * 3_600_000);
}

/** Föregående period: lika lång, slutar där den här börjar. */
export const forePeriod = (p: Period): Period => ({ fran: new Date(p.fran.getTime() - (p.till.getTime() - p.fran.getTime())), till: p.fran });

const KATEGORI = kategoriSql("ol.kind", "coalesce(cp.spec->'product'->>'name', ol.title)", "ol.sku");

/** Orderraderna med filtren: $1 bolag, $2 från, $3 till, $4 klubb, $5 kategori, $6 artikel. */
const RADER = `
  SELECT o.id AS order_id, o.club_id, o.created_at, ol.sku, ol.title, ol.qty, ol.qty * ol.unit_sek AS summa, ${KATEGORI} AS kategori
  FROM orders o
  JOIN order_lines ol ON ol.order_id = o.id
  LEFT JOIN club_products cp ON cp.id = ol.club_product_id
  WHERE o.status <> 'avbruten' AND ($1::text IS NULL OR o.company_id = $1) AND o.created_at >= $2 AND o.created_at < $3
    AND ($4::text IS NULL OR o.club_id = $4) AND ($6::text IS NULL OR ol.sku = $6)`;
const MED_KATEGORI = `WITH r AS (${RADER}) SELECT * FROM r WHERE ($5::text IS NULL OR kategori = $5)`;

/** Klubbens namn ur dess produkter (klubbregistrets namn när produkten skapades). */
const KLUBBNAMN = `coalesce((SELECT spec->'club'->>'name' FROM club_products x WHERE x.club_id = k.club_id AND spec ? 'club' ORDER BY updated_at DESC LIMIT 1), k.club_id)`;

const params = (f: DashFilter, p: Period) => [f.bolag, p.fran, p.till, f.clubId ?? null, f.kategori ?? null, f.sku ?? null];

async function nyckeltal(f: DashFilter, p: Period): Promise<Nyckeltal> {
  const [[o], [s]] = await Promise.all([
    query<{ ordrar: string; forsaljning: string | null; antal: string | null; klubbar: string }>(
      `WITH r AS (${MED_KATEGORI}) SELECT count(DISTINCT order_id) AS ordrar, sum(summa) AS forsaljning, sum(qty) AS antal, count(DISTINCT club_id) AS klubbar FROM r`,
      params(f, p),
    ),
    // Shopparna: klubbar och artiklar som är publicerade nu (inte per period).
    query<{ klubbar: string; artiklar: string }>(
      `SELECT count(DISTINCT cp.club_id) AS klubbar, count(*) AS artiklar FROM club_products cp JOIN designs d ON d.id = cp.design_id
       WHERE cp.status = 'publicerad' AND NOT ${doldEgenSql("cp.sku")} AND ($1::text IS NULL OR d.company_id = $1) AND ($2::text IS NULL OR cp.club_id = $2) AND ($3::text IS NULL OR cp.sku = $3)
         AND ($4::text IS NULL OR ${kategoriSql("cp.kind", "coalesce(cp.spec->'product'->>'name', cp.title)", "cp.sku")} = $4)`,
      [f.bolag, f.clubId ?? null, f.sku ?? null, f.kategori ?? null],
    ),
  ]);
  const ordrar = Number(o?.ordrar ?? 0);
  const forsaljning = Number(o?.forsaljning ?? 0);
  return { ordrar, forsaljning, antal: Number(o?.antal ?? 0), snittorder: ordrar ? Math.round(forsaljning / ordrar) : 0, klubbarMedOrder: Number(o?.klubbar ?? 0), aktivaKlubbar: Number(s?.klubbar ?? 0), publiceradeArtiklar: Number(s?.artiklar ?? 0) };
}

export async function dashboard(f: DashFilter): Promise<Dashboard> {
  const p = f.period;
  const steg = p.till.getTime() - p.fran.getTime() > 92 * DAG ? "vecka" : "dag";
  const [nu, fore, serie, produkter, klubbar, mojligheter] = await Promise.all([
    nyckeltal(f, p),
    nyckeltal(f, forePeriod(p)),
    query<{ fran: Date; ordrar: string; forsaljning: string | null }>(
      // Dagarna och veckorna räknas i svensk tid, oavsett databasens tidszon.
      `WITH r AS (${MED_KATEGORI}), s AS (SELECT generate_series(date_trunc('${steg === "dag" ? "day" : "week"}', $2::timestamptz, '${TZ}'), $3::timestamptz - interval '1 second', interval '1 ${steg === "dag" ? "day" : "week"}') AS fran)
       SELECT s.fran, count(DISTINCT r.order_id) AS ordrar, sum(r.summa) AS forsaljning FROM s
       LEFT JOIN r ON date_trunc('${steg === "dag" ? "day" : "week"}', r.created_at, '${TZ}') = s.fran GROUP BY s.fran ORDER BY s.fran`,
      params(f, p),
    ),
    query<{ sku: string; title: string; kategori: Kategori; antal: string; forsaljning: string }>(
      `WITH r AS (${MED_KATEGORI}) SELECT sku, min(title) AS title, min(kategori) AS kategori, sum(qty) AS antal, sum(summa) AS forsaljning FROM r GROUP BY sku ORDER BY sum(qty) DESC, sku LIMIT 10`,
      params(f, p),
    ),
    query<{ club_id: string; club_name: string; ordrar: string; forsaljning: string }>(
      `WITH r AS (${MED_KATEGORI}), k AS (SELECT club_id, count(DISTINCT order_id) AS ordrar, sum(summa) AS forsaljning FROM r GROUP BY club_id)
       SELECT k.club_id, ${KLUBBNAMN} AS club_name, k.ordrar, k.forsaljning FROM k ORDER BY k.forsaljning DESC, k.club_id LIMIT 10`,
      params(f, p),
    ),
    // Klubbar med publicerade produkter men utan ordrar under perioden.
    query<{ club_id: string; club_name: string; publicerade: string }>(
      `WITH k AS (
         SELECT cp.club_id, count(*) AS publicerade FROM club_products cp JOIN designs d ON d.id = cp.design_id
         WHERE cp.status = 'publicerad' AND NOT ${doldEgenSql("cp.sku")} AND ($1::text IS NULL OR d.company_id = $1) AND ($4::text IS NULL OR cp.club_id = $4)
         GROUP BY cp.club_id)
       SELECT k.club_id, ${KLUBBNAMN} AS club_name, k.publicerade FROM k
       WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.club_id = k.club_id AND o.status <> 'avbruten' AND o.created_at >= $2 AND o.created_at < $3 AND ($1::text IS NULL OR o.company_id = $1))
       ORDER BY k.publicerade DESC, k.club_id LIMIT 10`,
      [f.bolag, p.fran, p.till, f.clubId ?? null],
    ),
  ]);
  return {
    nu,
    fore,
    steg,
    serie: serie.map((r) => ({ fran: new Date(r.fran).toISOString(), ordrar: Number(r.ordrar), forsaljning: Number(r.forsaljning ?? 0) })),
    toppProdukter: produkter.map((r) => ({ sku: r.sku, title: r.title, kategori: r.kategori, antal: Number(r.antal), forsaljning: Number(r.forsaljning) })),
    toppKlubbar: klubbar.map((r) => ({ clubId: r.club_id, clubName: r.club_name, ordrar: Number(r.ordrar), forsaljning: Number(r.forsaljning) })),
    mojligheter: mojligheter.map((r) => ({ clubId: r.club_id, clubName: r.club_name, publicerade: Number(r.publicerade) })),
  };
}

/** Förändringen mot perioden innan, som andel (0,25 = +25 %), eller null när det inte fanns något att jämföra med. */
export const forandring = (nu: number, fore: number) => (fore ? (nu - fore) / fore : null);

/** Orderraderna för exporten, med filtren. */
export async function orderrader(f: DashFilter) {
  return query<{ datum: Date; nummer: string; klubb: string; klubbnamn: string; sku: string; title: string; kategori: Kategori; storlek: string | null; antal: number; styckpris: string; summa: string; status: string }>(
    `SELECT o.created_at AS datum, o.number AS nummer, o.club_id AS klubb, ${KLUBBNAMN.replace(/k\.club_id/g, "o.club_id")} AS klubbnamn, ol.sku, ol.title, ${KATEGORI} AS kategori, ol.size AS storlek,
       ol.qty AS antal, ol.unit_sek AS styckpris, ol.qty * ol.unit_sek AS summa, o.status
     FROM orders o JOIN order_lines ol ON ol.order_id = o.id LEFT JOIN club_products cp ON cp.id = ol.club_product_id
     WHERE o.status <> 'avbruten' AND ($1::text IS NULL OR o.company_id = $1) AND o.created_at >= $2 AND o.created_at < $3
       AND ($4::text IS NULL OR o.club_id = $4) AND ($6::text IS NULL OR ol.sku = $6) AND ($5::text IS NULL OR ${KATEGORI} = $5)
     ORDER BY o.created_at DESC, o.number, ol.pos LIMIT 50000`,
    params(f, f.period),
  );
}
