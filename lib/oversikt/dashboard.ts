import { KALLOR, type Kalla, Parametrar, type Period, raderSql, type Urval } from "@/lib/forsaljning/rader";
import { query } from "@/lib/poc/db";
import { svenskDag, svenskMidnatt } from "./datum";
import type { Kategori } from "./kategori";
import { shopPerKlubb, type ShopTal } from "./shoppar";

/**
 * Översiktens siffror (New Waves krav U2 13): ordrar, försäljning och det som beställs mest för en period, med samma
 * siffror för perioden innan. Raderna kommer ur lib/forsaljning/rader.ts (shoppen, beställningarna och det inlästa),
 * och artiklarna i shopparna räknas som i listan över shopparna (./shoppar.ts). Listorna är hela: sidorna visar början
 * av dem, och Excel allt.
 *
 * `belopp: false` är för den som inte får se priser: då lämnar beloppen aldrig servern, och listorna står i
 * antalsordning.
 */

export { svenskDag, svenskMidnatt };
export type { Period };
export type DashFilter = Urval & { period: Period; belopp?: boolean };

/** Beloppen är null för den som inte får se priser. */
export type Tal = { ordrar: number; forsaljning: number | null; antal: number };
export type Nyckeltal = Tal & { snittorder: number | null; klubbarMedOrder: number; utanPris: number };
export type Punkt = { fran: string; ordrar: number; forsaljning: number | null; antal: number };
export type ProduktTal = Tal & { /** Så många av de sålda saknar pris och ingår inte i beloppet. */ utanPris: number; sku: string; titel: string; kategori: Kategori; klubbar: number; fore: Tal };
export type KlubbTal = Tal & { utanPris: number; clubId: string; namn: string; fore: Tal; senast: string | null; perKalla: Partial<Record<Kalla, Tal>> };
export type Dashboard = {
  nu: Nyckeltal;
  fore: Nyckeltal;
  perKalla: Record<Kalla, Tal>;
  /** Per dag, per vecka när perioden är längre än tre månader, per månad när den är längre än två år. */
  steg: Steg;
  serie: Punkt[];
  serieFore: Punkt[];
  produkter: ProduktTal[];
  klubbar: KlubbTal[];
  /** Shopparna nu, inte för perioden. */
  shop: { klubbar: number; publicerade: number; vantar: number };
};
export type Steg = "dag" | "vecka" | "manad";

const DAG = 86_400_000;
const TZ = "Europe/Stockholm";

/** Föregående period: lika många dagar, slutar där den här börjar. Räknas i svenska dagar, så att en omställd klocka inte flyttar gränsen. */
export function forePeriod(p: Period): Period {
  const dagar = Math.round((p.till.getTime() - p.fran.getTime()) / DAG);
  return { fran: svenskMidnatt(svenskDag(new Date(p.fran.getTime() - dagar * DAG + DAG / 2))), till: p.fran };
}

export const steget = (p: Period): Steg => {
  const dagar = (p.till.getTime() - p.fran.getTime()) / DAG;
  return dagar > 731 ? "manad" : dagar > 92.5 ? "vecka" : "dag";
};
const PG_STEG: Record<Steg, string> = { dag: "day", vecka: "week", manad: "month" };

type SqlTal = { ordrar: number; forsaljning: number; antal: number; utan_pris: number };
const TAL = "count(DISTINCT order_id) FILTER (WHERE antal > 0)::int AS ordrar, sum(summa)::float8 AS forsaljning, sum(antal)::int AS antal, sum(utan_pris)::int AS utan_pris";
const TAL_FORE = TAL.replace("WHERE antal > 0", "WHERE antal > 0 AND NOT nu").replace("sum(summa)", "sum(summa) FILTER (WHERE NOT nu)").replace("sum(antal)", "sum(antal) FILTER (WHERE NOT nu)").replace("sum(utan_pris)", "sum(utan_pris) FILTER (WHERE NOT nu)");
const TAL_NU = TAL_FORE.replaceAll("NOT nu", "nu");
const PAR = `${TAL_NU}, ${TAL_FORE.replaceAll(/ AS (\w+)/g, " AS fore_$1")}`;

const ore = (n: number | null | undefined) => Math.round(Number(n ?? 0) * 100) / 100;
const tal = (r: Partial<SqlTal> | undefined, belopp: boolean): Tal => ({ ordrar: r?.ordrar ?? 0, forsaljning: belopp ? ore(r?.forsaljning) : null, antal: r?.antal ?? 0 });
type Rad = SqlTal & { fore_ordrar: number; fore_forsaljning: number; fore_antal: number };
const talFore = (r: Rad, belopp: boolean): Tal => tal({ ordrar: r.fore_ordrar, forsaljning: r.fore_forsaljning, antal: r.fore_antal }, belopp);

export async function dashboard(f: DashFilter): Promise<Dashboard> {
  const belopp = f.belopp !== false;
  const fore = forePeriod(f.period);
  const steg = steget(f.period);
  const P = new Parametrar();
  const cte = raderSql(f, { fran: fore.fran, till: f.period.till }, P);
  const [nuFran, foreFran, till] = [P.p(f.period.fran), P.p(fore.fran), P.p(f.period.till)];
  // Dagarna, veckorna och månaderna räknas i svensk tid, oavsett databasens tidszon.
  const bit = (v: string) => `date_trunc('${PG_STEG[steg]}', ${v}::timestamptz AT TIME ZONE '${TZ}')`;
  const serie = (nu: boolean) => {
    const [a, b] = nu ? [nuFran, till] : [foreFran, nuFran];
    return `(SELECT coalesce(json_agg(t ORDER BY t.fran), '[]') FROM (
      SELECT s.fran AT TIME ZONE '${TZ}' AS fran, ${TAL} FROM generate_series(${bit(a)}, (${b}::timestamptz - interval '1 second') AT TIME ZONE '${TZ}', interval '1 ${PG_STEG[steg]}') AS s(fran)
      LEFT JOIN r ON r.bit = s.fran AND ${nu ? "r.nu" : "NOT r.nu"} GROUP BY s.fran) t)`;
  };
  const [[svar], shop] = await Promise.all([
    query<{ tal: (SqlTal & { nu: boolean; kalla: Kalla | null; klubbar: number })[]; serie: (SqlTal & { fran: string })[]; serie_fore: (SqlTal & { fran: string })[]; produkter: (Rad & { sku: string; titel: string; kategori: Kategori; klubbar: number })[]; klubbar: (Rad & { club_id: string; senast: string })[]; klubb_kalla: (SqlTal & { club_id: string; kalla: Kalla })[] }>(
      `WITH ${cte}, r AS MATERIALIZED (SELECT *, datum >= ${nuFran} AS nu, ${bit("datum")} AS bit FROM rad)
       SELECT
         (SELECT coalesce(json_agg(t), '[]') FROM (SELECT nu, kalla, ${TAL}, count(DISTINCT club_id)::int AS klubbar FROM r GROUP BY GROUPING SETS ((nu), (nu, kalla))) t) AS tal,
         ${serie(true)} AS serie,
         ${serie(false)} AS serie_fore,
         (SELECT coalesce(json_agg(t), '[]') FROM (SELECT sku, min(titel) AS titel, min(kategori) AS kategori, count(DISTINCT club_id) FILTER (WHERE nu)::int AS klubbar, ${PAR} FROM r GROUP BY sku) t) AS produkter,
         (SELECT coalesce(json_agg(t), '[]') FROM (SELECT club_id, max(datum) AS senast, ${PAR} FROM r GROUP BY club_id) t) AS klubbar,
         (SELECT coalesce(json_agg(t), '[]') FROM (SELECT club_id, kalla, ${TAL} FROM r WHERE nu GROUP BY club_id, kalla) t) AS klubb_kalla`,
      P.varden,
    ),
    shopPerKlubb({ bolag: f.bolag, klubbar: f.insyn ? (f.klubbar ?? f.insyn.klubbar).filter((k) => f.insyn!.klubbar.includes(k)) : f.klubbar, kategori: f.kategori, sku: f.sku }),
  ]);
  const rad = (nu: boolean, kalla: Kalla | null) => svar.tal.find((t) => t.nu === nu && t.kalla === kalla);
  const nyckeltal = (nu: boolean): Nyckeltal => {
    const r = rad(nu, null);
    const t = tal(r, belopp);
    return { ...t, snittorder: t.forsaljning === null ? null : t.ordrar ? Math.round(t.forsaljning / t.ordrar) : 0, klubbarMedOrder: r?.klubbar ?? 0, utanPris: r?.utan_pris ?? 0 };
  };
  const punkt = (r: SqlTal & { fran: string }): Punkt => ({ fran: new Date(r.fran).toISOString(), ...tal(r, belopp) });
  const namn = await klubbnamn(svar.klubbar.map((k) => k.club_id), f.bolag);
  const perKlubb = new Map<string, Partial<Record<Kalla, Tal>>>();
  for (const k of svar.klubb_kalla) perKlubb.set(k.club_id, { ...perKlubb.get(k.club_id), [k.kalla]: tal(k, belopp) });
  const storst = ordning(belopp);
  return {
    nu: nyckeltal(true),
    fore: nyckeltal(false),
    perKalla: Object.fromEntries(KALLOR.map((k) => [k, tal(rad(true, k), belopp)])) as Record<Kalla, Tal>,
    steg,
    serie: svar.serie.map(punkt),
    serieFore: svar.serie_fore.map(punkt),
    produkter: svar.produkter
      .map((r) => ({ sku: r.sku, titel: r.titel, kategori: r.kategori, klubbar: r.klubbar, utanPris: r.utan_pris ?? 0, ...tal(r, belopp), fore: talFore(r, belopp) }))
      .sort((a, b) => b.antal - a.antal || a.sku.localeCompare(b.sku)),
    klubbar: svar.klubbar
      .map((r) => ({ clubId: r.club_id, namn: namn.get(r.club_id) ?? r.club_id, utanPris: r.utan_pris ?? 0, ...tal(r, belopp), fore: talFore(r, belopp), senast: r.senast ? new Date(r.senast).toISOString() : null, perKalla: perKlubb.get(r.club_id) ?? {} }))
      .sort((a, b) => storst(a, b) || a.namn.localeCompare(b.namn, "sv")),
    shop: summaShop(shop),
  };
}

/** Störst först: i kronor, eller i antal för den som inte ser priser. */
export const ordning = (belopp: boolean) => (a: Tal, b: Tal) => (belopp ? (b.forsaljning ?? 0) - (a.forsaljning ?? 0) : 0) || b.antal - a.antal;

export function summaShop(per: Map<string, ShopTal>): Dashboard["shop"] {
  let [klubbar, publicerade, vantar] = [0, 0, 0];
  for (const t of per.values()) {
    if (t.publicerade) klubbar++;
    publicerade += t.publicerade;
    vantar += t.vantar;
  }
  return { klubbar, publicerade, vantar };
}

/**
 * Klubbarnas namn: som på deras senaste produkt i bolaget (samma som i shopparna och på ordrarna), annars
 * klubbregistrets. En klubb som är ett annat bolags egen får inget namn här.
 */
export async function klubbnamn(ids: string[], bolag: string): Promise<Map<string, string>> {
  const unika = [...new Set(ids)];
  if (!unika.length) return new Map();
  const [produkt, register] = await Promise.all([
    query<{ club_id: string; namn: string | null }>("SELECT DISTINCT ON (cp.club_id) cp.club_id, cp.spec#>>'{club,name}' AS namn FROM club_products cp JOIN designs d ON d.id = cp.design_id WHERE cp.club_id = ANY($1::text[]) AND d.company_id = $2 AND cp.spec ? 'club' ORDER BY cp.club_id, cp.updated_at DESC", [unika, bolag]),
    query<{ club_id: string; namn: string | null }>("SELECT club_id, coalesce(name, reg_name) AS namn FROM club_registry WHERE club_id = ANY($1::text[]) AND (company_id IS NULL OR company_id = $2)", [unika, bolag]),
  ]);
  return new Map([...register, ...produkt].filter((r): r is { club_id: string; namn: string } => Boolean(r.namn)).map((r) => [r.club_id, r.namn]));
}

export { forandring } from "./tal";

export type Orderrad = { datum: Date; kalla: Kalla; nummer: string; club_id: string; sku: string; titel: string; kategori: Kategori; farg: string | null; storlek: string | null; antal: number; belopp: number | null; status: string };

/** Raderna bakom siffrorna, senaste först, för exporten och klubbens sida. */
export async function orderrader(f: DashFilter, { limit, offset = 0 }: { limit: number; offset?: number }): Promise<Orderrad[]> {
  const P = new Parametrar();
  const cte = raderSql(f, f.period, P);
  const rader = await query<Orderrad>(`WITH ${cte} SELECT datum, kalla, nummer, club_id, sku, titel, kategori, farg, storlek, antal, belopp::float8 AS belopp, status FROM rad ORDER BY datum DESC, order_id, sku, storlek, farg, antal, belopp LIMIT ${Math.floor(limit)} OFFSET ${Math.floor(offset)}`, P.varden);
  return f.belopp === false ? rader.map((r) => ({ ...r, belopp: null })) : rader;
}

export type OrderTal = Tal & { id: string; kalla: Kalla; nummer: string; clubId: string; datum: string; status: string; utanPris: number };

/** Ordrarna bakom siffrorna, en rad per order, senaste först. */
export async function ordrarna(f: DashFilter, limit = 50): Promise<{ ordrar: OrderTal[]; totalt: number }> {
  const P = new Parametrar();
  const cte = raderSql(f, f.period, P);
  const rader = await query<SqlTal & { order_id: string; kalla: Kalla; nummer: string; club_id: string; datum: Date; status: string; totalt: string }>(
    `WITH ${cte} SELECT order_id, min(kalla) AS kalla, min(nummer) AS nummer, min(club_id) AS club_id, max(datum) AS datum, min(status) AS status, ${TAL}, count(*) OVER () AS totalt FROM rad GROUP BY order_id ORDER BY max(datum) DESC, order_id LIMIT ${Math.floor(limit)}`,
    P.varden,
  );
  return { totalt: Number(rader[0]?.totalt ?? 0), ordrar: rader.map((r) => ({ id: r.order_id.slice(2), kalla: r.kalla, nummer: r.nummer, clubId: r.club_id, datum: new Date(r.datum).toISOString(), status: r.status, utanPris: r.utan_pris, ...tal(r, f.belopp !== false), ordrar: 1 })) };
}
