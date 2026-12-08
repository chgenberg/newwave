import { query, tx } from "@/lib/poc/db";
import type { CraftPris, Kalla, Land, Produkt, Storlek } from "./typer";

/**
 * Prisbevakningens tabeller. Produkterna är Crafts artiklar och färger (nyckel = artikelnummer med färgkod), butikerna
 * är sajter per land, en träff är en produktsida hos en butik, och varje körning lägger ett pris per träff – så byggs
 * historiken upp vecka för vecka. Tabellerna skapas av koden, som plattformens övriga.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS pb_produkter (
  nyckel text PRIMARY KEY,
  varumarke text NOT NULL,
  artikelnr text NOT NULL,
  fargkod text NOT NULL,
  namn text NOT NULL,
  kategori text NOT NULL DEFAULT '',
  bild text,
  storlekar jsonb NOT NULL DEFAULT '[]',
  craft jsonb NOT NULL DEFAULT '{}',
  bevakas boolean NOT NULL DEFAULT true,
  uppdaterad timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pb_butiker (
  id text PRIMARY KEY,
  land text NOT NULL,
  namn text NOT NULL,
  doman text NOT NULL,
  sok text,
  kalla text NOT NULL DEFAULT 'lista',
  status text NOT NULL DEFAULT 'okand',
  anteckning text NOT NULL DEFAULT '',
  uppdaterad timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pb_korningar (
  id bigserial PRIMARY KEY,
  start timestamptz NOT NULL DEFAULT now(),
  slut timestamptz,
  status text NOT NULL DEFAULT 'pagar',
  statistik jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS pb_traffar (
  id bigserial PRIMARY KEY,
  produkt text NOT NULL REFERENCES pb_produkter(nyckel),
  butik text NOT NULL REFERENCES pb_butiker(id),
  land text NOT NULL,
  url text NOT NULL,
  matchat text NOT NULL,
  forst timestamptz NOT NULL DEFAULT now(),
  senast timestamptz NOT NULL DEFAULT now(),
  UNIQUE (produkt, butik, url)
);
CREATE TABLE IF NOT EXISTS pb_priser (
  id bigserial PRIMARY KEY,
  traff bigint NOT NULL REFERENCES pb_traffar(id),
  korning bigint REFERENCES pb_korningar(id),
  pris numeric NOT NULL,
  valuta text NOT NULL,
  ordinarie numeric,
  i_lager boolean,
  kalla text NOT NULL,
  tid timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pb_priser_traff ON pb_priser (traff, tid DESC);
ALTER TABLE pb_priser ADD COLUMN IF NOT EXISTS osaker boolean NOT NULL DEFAULT false;
ALTER TABLE pb_butiker ADD COLUMN IF NOT EXISTS hamtning text NOT NULL DEFAULT 'webblasare';
ALTER TABLE pb_butiker ADD COLUMN IF NOT EXISTS marke text;
`;

const g = globalThis as unknown as { pbSchema?: { sql: string; ready: Promise<void> } };
function ready(): Promise<void> {
  if (g.pbSchema?.sql !== SCHEMA) {
    const run = tx(async (db) => {
      await query("SELECT pg_advisory_xact_lock(4711051)", [], db);
      await query(SCHEMA, [], db);
    });
    g.pbSchema = { sql: SCHEMA, ready: run };
    run.catch(() => {
      if (g.pbSchema?.ready === run) g.pbSchema = undefined;
    });
  }
  return g.pbSchema!.ready;
}

// ── Produkter ────────────────────────────────────────────────────────────────────────────────────────────────────

export async function sparaProdukt(p: Produkt): Promise<void> {
  await ready();
  await query(
    `INSERT INTO pb_produkter (nyckel, varumarke, artikelnr, fargkod, namn, kategori, bild, storlekar, craft, uppdaterad)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
     ON CONFLICT (nyckel) DO UPDATE SET varumarke=$2, artikelnr=$3, fargkod=$4, namn=$5, kategori=$6, bild=$7, storlekar=$8,
       craft = pb_produkter.craft || $9, uppdaterad=now()`,
    [p.nyckel, p.varumarke, p.artikelnr, p.fargkod, p.namn, p.kategori, p.bild, JSON.stringify(p.storlekar), JSON.stringify(p.craft)],
  );
}

type ProduktRad = { nyckel: string; varumarke: string; artikelnr: string; fargkod: string; namn: string; kategori: string; bild: string | null; storlekar: Storlek[]; craft: Partial<Record<Land, CraftPris>> };

export async function bevakadeProdukter(): Promise<Produkt[]> {
  await ready();
  return query<ProduktRad>("SELECT nyckel, varumarke, artikelnr, fargkod, namn, kategori, bild, storlekar, craft FROM pb_produkter WHERE bevakas ORDER BY namn, nyckel");
}

/** Alla artiklar i katalogen, också de som inte bevakas – för att katalogkörningen ska veta vad som redan är läst. */
export async function allaProdukter(): Promise<Produkt[]> {
  await ready();
  return query<ProduktRad>("SELECT nyckel, varumarke, artikelnr, fargkod, namn, kategori, bild, storlekar, craft FROM pb_produkter");
}

/** Crafts pris i ett land på en artikel som redan finns (övriga fält rörs inte). */
export async function sparaCraftPris(nyckel: string, land: Land, pris: CraftPris): Promise<void> {
  await ready();
  await query("UPDATE pb_produkter SET craft = craft || jsonb_build_object($2::text, $3::jsonb), uppdaterad = now() WHERE nyckel = $1", [nyckel, land, JSON.stringify(pris)]);
}

// ── Butiker ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * En butik i ett land. `sok` är sökadressen med {q}; `marke` en sida som listar butikens Craft-produkter (med {sida}
 * för sidnummer om den bläddras). `hamtning` är "direkt" när sidorna går att läsa utan JavaScript, annars "webblasare".
 */
export type Butik = { id: string; land: Land; namn: string; doman: string; sok: string | null; marke: string | null; hamtning: "direkt" | "webblasare"; kalla: string; status: string; anteckning: string };

export async function sparaButik(b: Omit<Butik, "status" | "anteckning"> & Partial<Pick<Butik, "status" | "anteckning">>): Promise<void> {
  await ready();
  await query(
    `INSERT INTO pb_butiker (id, land, namn, doman, sok, marke, hamtning, kalla, status, anteckning) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9,'okand'),COALESCE($10,''))
     ON CONFLICT (id) DO UPDATE SET land=$2, namn=$3, doman=$4, sok=$5, marke=$6, hamtning=$7, kalla=$8,
       status=COALESCE($9, pb_butiker.status), anteckning=COALESCE($10, pb_butiker.anteckning), uppdaterad=now()`,
    [b.id, b.land, b.namn, b.doman, b.sok, b.marke, b.hamtning, b.kalla, b.status ?? null, b.anteckning ?? null],
  );
}

export async function butikStatus(id: string, status: string, anteckning: string): Promise<void> {
  await ready();
  await query("UPDATE pb_butiker SET status=$2, anteckning=$3, uppdaterad=now() WHERE id=$1", [id, status, anteckning]);
}

export async function butiker(): Promise<Butik[]> {
  await ready();
  return query<Butik>("SELECT id, land, namn, doman, sok, marke, hamtning, kalla, status, anteckning FROM pb_butiker ORDER BY land, namn");
}

// ── Körningar, träffar och priser ─────────────────────────────────────────────────────────────────────────────────

export async function nyKorning(): Promise<number> {
  await ready();
  const [r] = await query<{ id: string }>("INSERT INTO pb_korningar DEFAULT VALUES RETURNING id");
  return Number(r.id);
}

export async function avslutaKorning(id: number, status: string, statistik: Record<string, unknown>): Promise<void> {
  await ready();
  // En fortsatt körning lägger till sin statistik i stället för att skriva över.
  await query("UPDATE pb_korningar SET slut=now(), status=$2, statistik = statistik || $3 WHERE id=$1", [id, status, JSON.stringify(statistik)]);
}

export async function senasteKorning(): Promise<number | null> {
  await ready();
  const [r] = await query<{ id: string }>("SELECT id FROM pb_korningar WHERE status IN ('klar','pagar') ORDER BY id DESC LIMIT 1");
  return r ? Number(r.id) : null;
}

/** Sparar en träff (en produktsida hos en butik) och dess pris i körningen. */
export async function sparaPris(t: { produkt: string; butik: string; land: Land; url: string; matchat: string }, p: { korning: number | null; pris: number; valuta: string; ordinarie: number | null; iLager: boolean | null; kalla: Kalla; osaker: boolean }): Promise<void> {
  await ready();
  await tx(async (db) => {
    const [traff] = await query<{ id: string }>(
      `INSERT INTO pb_traffar (produkt, butik, land, url, matchat) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (produkt, butik, url) DO UPDATE SET senast=now(), matchat=$5 RETURNING id`,
      [t.produkt, t.butik, t.land, t.url, t.matchat],
      db,
    );
    await query("INSERT INTO pb_priser (traff, korning, pris, valuta, ordinarie, i_lager, kalla, osaker) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [traff.id, p.korning, p.pris, p.valuta, p.ordinarie, p.iLager, p.kalla, p.osaker], db);
  });
}

/** Butikernas träffar (inte Crafts egna), för efterkontrollen: id, artikel, butik och sidan. */
export async function butiksTraffar(butiker?: string[]): Promise<{ id: string; produkt: string; butik: string; url: string }[]> {
  await ready();
  return query(
    `SELECT t.id, t.produkt, t.butik, t.url FROM pb_traffar t JOIN pb_butiker b ON b.id = t.butik
     WHERE b.kalla <> 'craft' AND ($1::text[] IS NULL OR t.butik = ANY($1)) ORDER BY t.butik, t.url`,
    [butiker ?? null],
  );
}

/** Artiklar och butiker som redan har ett pris i körningen, som "produkt|butik". */
export async function prisatIKorning(korning: number): Promise<Set<string>> {
  await ready();
  const rader = await query<{ k: string }>("SELECT DISTINCT t.produkt || '|' || t.butik AS k FROM pb_priser pr JOIN pb_traffar t ON t.id = pr.traff WHERE pr.korning = $1", [korning]);
  return new Set(rader.map((r) => r.k));
}

/** Tar bort en träff som inte håller (fel artikel på sidan) med alla dess priser. */
export async function taBortTraff(id: string): Promise<void> {
  await ready();
  await tx(async (db) => {
    await query("DELETE FROM pb_priser WHERE traff = $1", [id], db);
    await query("DELETE FROM pb_traffar WHERE id = $1", [id], db);
  });
}

/** Alla priser med produkt, butik och träff – det rapporten och sidan byggs av. */
export type PrisRad = {
  produkt: string; namn: string; artikelnr: string; fargkod: string; kategori: string; varumarke: string; storlekar: Storlek[]; craft: Partial<Record<Land, CraftPris>>;
  butik: string; butiknamn: string; doman: string; land: Land; url: string; matchat: string;
  pris: string; valuta: string; ordinarie: string | null; i_lager: boolean | null; kalla: string; osaker: boolean; tid: Date; korning: string | null;
};

export async function allaPriser(): Promise<PrisRad[]> {
  await ready();
  return query<PrisRad>(`
    SELECT p.nyckel AS produkt, p.namn, p.artikelnr, p.fargkod, p.kategori, p.varumarke, p.storlekar, p.craft,
           b.id AS butik, b.namn AS butiknamn, b.doman, t.land, t.url, t.matchat,
           pr.pris, pr.valuta, pr.ordinarie, pr.i_lager, pr.kalla, pr.osaker, pr.tid, pr.korning
    FROM pb_priser pr JOIN pb_traffar t ON t.id = pr.traff JOIN pb_produkter p ON p.nyckel = t.produkt JOIN pb_butiker b ON b.id = t.butik
    ORDER BY p.namn, t.land, b.namn, pr.tid`);
}
