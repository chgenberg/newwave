import { LAGE_SQL, nwgSchemaKlar, SKILLNAD_SQL, type StilLage } from "@/lib/nwg/stil";
import { query } from "@/lib/poc/db";
import type { Bolag } from "@/lib/poc/store";
import { doldEgenSql, KATEGORIER, type Kategori, kategoriSql } from "./kategori";

/**
 * Översikten över klubbarnas shoppar (New Waves krav 9): vilka produkter och designer som finns i varje klubbs shop,
 * med läget per produkt, filter på klubb, kategori och läge, och när produkten senast synkades med New Wave.
 *
 * Läget räknas i databasen ur klubbprodukten och New Wave-stilen (lib/nwg/stil.ts), så att listan och summorna säger
 * samma sak:
 * - "utkast": inte godkänd för shoppen än.
 * - "godkänd": godkänd i Next Wave, men inte uppladdad till New Wave (bara New Waves blankplagg laddas upp).
 * - "publicerad": säljs – uppladdad och aktiv hos New Wave, eller (för produkter som inte går via New Wave, som den
 *   stickade halsduken) publicerad i klubbens shop.
 * - "avpublicerad": borttagen ur shoppen, avstängd hos New Wave, eller en egen produkt som bolaget har dolt.
 * - "åtgärd": något måste göras – bygget gav fel eller en anmärkning, New Wave sa nej, produkten har ändrats sedan den
 *   laddades upp, eller läget som lästs tillbaka från New Wave är ett annat än vårt (lib/nwg/avlasning.ts).
 */

export const LAGEN = ["utkast", "godkänd", "publicerad", "avpublicerad", "åtgärd"] as const;
export type ShopLage = (typeof LAGEN)[number];
export const isShopLage = (v: unknown): v is ShopLage => LAGEN.includes(v as ShopLage);

export const LAGE_NAMN: Record<ShopLage, string> = {
  utkast: "Utkast",
  godkänd: "Godkänd",
  publicerad: "Publicerad",
  avpublicerad: "Avpublicerad",
  åtgärd: "Kräver åtgärd",
};

export type ShopRad = {
  clubProductId: string;
  clubId: string;
  clubName: string;
  designId: string;
  designName: string;
  sku: string;
  title: string;
  kategori: Kategori;
  priceSek: number;
  lage: ShopLage;
  /** New Wave-stilens läge, för produkter som går via New Wave. */
  nwLage?: StilLage;
  /** Varför produkten kräver åtgärd: New Waves feltext eller byggets anmärkningar. */
  skal: string[];
  /** När produkten senast laddades upp till New Wave. */
  synkadAt?: string;
  /** När New Wave senast kontrollerade produkten. */
  kontrolleradAt?: string;
  /** Läget läst ur New Waves katalog, och när det lästes. */
  hosNw?: { aktiv: boolean; at: string };
  updatedAt: string;
};

export type ShopFilter = { bolag: Bolag; clubId?: string; klubbar?: string[]; sku?: string; kategori?: Kategori; lage?: ShopLage; q?: string; limit?: number; offset?: number; /** Hela listan, för Excel. */ allt?: boolean };

export type ShopOversikt = {
  rader: ShopRad[];
  /** Antal rader med filtret, utan sidindelningen. */
  totalt: number;
  /** Antal per läge och per kategori, med de andra filtren (klubb, sökning) men utan läget respektive kategorin. */
  perLage: Record<ShopLage, number>;
  perKategori: Record<Kategori, number>;
  /** Klubbar med minst en publicerad produkt, med de andra filtren men utan läget. */
  klubbarMedShop: number;
};

const NWG_PRODUKT = `(cp.kind = 'plagg' AND coalesce(cp.spec->'product'->>'baseId', '') LIKE 'nwg-%')`;
const PRODUKTNAMN = `coalesce(cp.spec->'product'->>'name', cp.title)`;

/** En rad per klubbprodukt i bolaget, med läget och kategorin uträknade. */
const BAS = `
  SELECT cp.id, cp.club_id, cp.design_id, cp.sku, cp.title, cp.price_sek, cp.updated_at,
    coalesce(cp.spec->'club'->>'name', cp.club_id) AS club_name,
    d.name AS design_name,
    ${kategoriSql("cp.kind", PRODUKTNAMN, "cp.sku")} AS kategori,
    s.lage AS nw_lage, s.problem, s.nw_fel, s.sent_at, s.kontroll_at, s.nw_aktiv, s.nw_last_at, s.skillnad,
    CASE
      WHEN s.skillnad THEN 'åtgärd'
      WHEN cp.status = 'borttagen' OR s.lage = 'avstängd' THEN 'avpublicerad'
      WHEN s.lage IN ('fel', 'anmärkning', 'nekad', 'ändrad') THEN 'åtgärd'
      WHEN cp.status = 'utkast' THEN 'utkast'
      WHEN ${doldEgenSql("cp.sku")} THEN 'avpublicerad'
      WHEN s.lage = 'uppladdad' OR NOT ${NWG_PRODUKT} THEN 'publicerad'
      ELSE 'godkänd'
    END AS lage
  FROM club_products cp
  JOIN designs d ON d.id = cp.design_id
  LEFT JOIN (SELECT club_product_id, problem, nw_fel, sent_at, kontroll_at, nw_aktiv, nw_last_at, ${SKILLNAD_SQL} AS skillnad, ${LAGE_SQL} AS lage FROM nwg_styles) s ON s.club_product_id = cp.id
  WHERE ($1::text IS NULL OR d.company_id = $1)`;

/** Klubbens produkter i shoppen: säljs nu, godkända som väntar på uppladdning till New Wave, och kräver åtgärd. */
export type ShopTal = { publicerade: number; vantar: number; atgard: number };

/**
 * Produkterna i varje klubbs shop, med samma lägen som i listan. "Publicerade artiklar" och "Klubbar med shop" i
 * översikten, på klubbens sida, i portalen och i Excel räknas alla härifrån.
 */
export async function shopPerKlubb(f: { bolag: Bolag; klubbar?: string[]; kategori?: Kategori; sku?: string }): Promise<Map<string, ShopTal>> {
  await nwgSchemaKlar();
  const rader = await query<{ club_id: string; publicerade: number; vantar: number; atgard: number }>(
    `WITH r AS (${BAS} AND ($2::text[] IS NULL OR cp.club_id = ANY($2)) AND ($3::text IS NULL OR cp.sku = $3))
     SELECT club_id, (count(*) FILTER (WHERE lage = 'publicerad'))::int AS publicerade, (count(*) FILTER (WHERE lage = 'godkänd'))::int AS vantar, (count(*) FILTER (WHERE lage = 'åtgärd'))::int AS atgard
     FROM r WHERE ($4::text IS NULL OR kategori = $4) GROUP BY club_id`,
    [f.bolag, f.klubbar ?? null, f.sku ?? null, f.kategori ?? null],
  );
  return new Map(rader.map((r) => [r.club_id, { publicerade: r.publicerade, vantar: r.vantar, atgard: r.atgard }]));
}

/** Det klubbarna har i sina shoppar eller är på väg att få: allt utom utkast och avpublicerat, en rad per klubb, artikel och färg. */
export type ShopPlagg = { clubId: string; sku: string; titel: string; kind: string; farg: string | null; kategori: Kategori; publicerad: boolean };

export async function shopensPlagg(f: { bolag: Bolag; klubbar?: string[] }): Promise<ShopPlagg[]> {
  await nwgSchemaKlar();
  const rader = await query<{ club_id: string; sku: string; titel: string; kind: string; farg: string | null; kategori: Kategori; publicerad: boolean }>(
    `WITH r AS (${BAS} AND ($2::text[] IS NULL OR cp.club_id = ANY($2)))
     SELECT r.club_id, r.sku, min(coalesce(cp.spec#>>'{product,name}', cp.title)) AS titel, min(cp.kind) AS kind, coalesce(cp.spec#>>'{color,name}', cp.spec#>>'{product,garment}') AS farg, min(r.kategori) AS kategori, bool_or(r.lage = 'publicerad') AS publicerad
     FROM r JOIN club_products cp ON cp.id = r.id WHERE r.lage IN ('publicerad', 'godkänd', 'åtgärd') GROUP BY r.club_id, r.sku, 5`,
    [f.bolag, f.klubbar ?? null],
  );
  return rader.map((r) => ({ clubId: r.club_id, sku: r.sku, titel: r.titel, kind: r.kind, farg: r.farg, kategori: r.kategori, publicerad: r.publicerad }));
}

const tom = <K extends string>(nycklar: readonly K[]) => Object.fromEntries(nycklar.map((k) => [k, 0])) as Record<K, number>;

export async function shopOversikt(f: ShopFilter): Promise<ShopOversikt> {
  await nwgSchemaKlar();
  const limit = f.allt ? 1_000_000 : Math.min(Math.max(1, f.limit ?? 50), 5000);
  const offset = Math.max(0, f.offset ?? 0);
  const sok = f.q?.trim() ? `%${f.q.trim().toLowerCase()}%` : null;
  const klubb = f.klubbar ?? (f.clubId ? [f.clubId] : null);
  const sku = f.sku ?? null;
  // $1 bolag, $2 klubbar, $3 sökning, $4 kategori, $5 läge, och sist artikeln
  const bas = (n: number) => `${BAS} AND ($${n}::text IS NULL OR cp.sku = $${n}) AND ($2::text[] IS NULL OR cp.club_id = ANY($2))`;
  const gemensamt = `($3::text IS NULL OR lower(club_name) LIKE $3 OR lower(title) LIKE $3 OR lower(design_name) LIKE $3 OR lower(sku) LIKE $3)`;
  const iKategori = "($4::text IS NULL OR kategori = $4)";
  const [rader, lagen, kategorier, klubbar] = await Promise.all([
    query(`WITH r AS (${bas(6)}) SELECT *, count(*) OVER () AS totalt FROM r WHERE ${gemensamt} AND ${iKategori} AND ($5::text IS NULL OR lage = $5) ORDER BY (lage = 'åtgärd') DESC, updated_at DESC, id LIMIT ${limit} OFFSET ${offset}`, [f.bolag, klubb, sok, f.kategori ?? null, f.lage ?? null, sku]),
    query<{ lage: ShopLage; n: string }>(`WITH r AS (${bas(5)}) SELECT lage, count(*) AS n FROM r WHERE ${gemensamt} AND ${iKategori} GROUP BY lage`, [f.bolag, klubb, sok, f.kategori ?? null, sku]),
    query<{ kategori: Kategori; n: string }>(`WITH r AS (${bas(5)}) SELECT kategori, count(*) AS n FROM r WHERE ${gemensamt} AND ($4::text IS NULL OR lage = $4) GROUP BY kategori`, [f.bolag, klubb, sok, f.lage ?? null, sku]),
    query<{ n: string }>(`WITH r AS (${bas(5)}) SELECT count(DISTINCT club_id) AS n FROM r WHERE lage = 'publicerad' AND ${gemensamt} AND ${iKategori}`, [f.bolag, klubb, sok, f.kategori ?? null, sku]),
  ]);
  const perLage = tom(LAGEN);
  for (const r of lagen) perLage[r.lage] = Number(r.n);
  const perKategori = tom(KATEGORIER);
  for (const r of kategorier) perKategori[r.kategori] = Number(r.n);
  return {
    rader: rader.map(tillRad),
    totalt: Number(rader[0]?.totalt ?? 0),
    perLage,
    perKategori,
    klubbarMedShop: Number(klubbar[0]?.n ?? 0),
  };
}

/** När läget senast lästes ur New Waves katalog (lib/nwg/avlasning.ts), för något av bolagets plagg. */
export async function senasteAvlasning(bolag: Bolag): Promise<string | undefined> {
  await nwgSchemaKlar();
  const [r] = await query<{ at: Date | null }>("SELECT max(s.nw_last_at) AS at FROM nwg_styles s JOIN designs d ON d.id = s.design_id WHERE d.company_id = $1", [bolag]);
  return r?.at ? new Date(r.at).toISOString() : undefined;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : undefined);

function tillRad(r: Record<string, unknown>): ShopRad {
  const problem = (r.problem as string[] | null) ?? [];
  const lage = r.lage as ShopLage;
  const skiljer = r.skillnad === true ? [r.nw_aktiv ? "Påslagen hos New Wave, avstängd här" : "Syns inte hos New Wave, påslagen här"] : [];
  const skal = lage === "åtgärd" ? [...skiljer, ...(r.nw_fel ? [String(r.nw_fel)] : []), ...(r.nw_lage === "ändrad" ? ["Ändrad sedan uppladdningen"] : []), ...problem] : [];
  return {
    clubProductId: String(r.id),
    clubId: String(r.club_id),
    clubName: String(r.club_name),
    designId: String(r.design_id),
    designName: String(r.design_name),
    sku: String(r.sku),
    title: String(r.title),
    kategori: r.kategori as Kategori,
    priceSek: Number(r.price_sek),
    lage,
    ...(r.nw_lage ? { nwLage: r.nw_lage as StilLage } : {}),
    skal,
    ...(r.sent_at ? { synkadAt: iso(r.sent_at) } : {}),
    ...(r.kontroll_at ? { kontrolleradAt: iso(r.kontroll_at) } : {}),
    ...(typeof r.nw_aktiv === "boolean" && r.nw_last_at ? { hosNw: { aktiv: r.nw_aktiv, at: iso(r.nw_last_at)! } } : {}),
    updatedAt: iso(r.updated_at) ?? "",
  };
}
