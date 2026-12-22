/**
 * Bolagens egna produkter (krav U1 2, U2 5.1–5.3): det som inte finns i New Waves sortiment, t.ex. en halsduk eller en
 * mössa från lager. Egen fil utan importer: lib/poc/db.ts läser den.
 *
 * - `egna_produkter`: produkten som den är nu. `version` räknas upp när något som syns eller tillverkas ändras.
 * - `egna_produkt_versioner`: varje version. En klubbprodukt pekar på sin version (`egen-<id>.<version>`), så att det
 *   som redan är publicerat och beställt står still när produkten ändras.
 * - `egna_produkt_foton`: fotona, kvadratiska på vit botten, med produktens uppmätta ruta i bilden.
 * - `produktkategorier`: kategorier som en administratör lagt till; de inbyggda ligger i lib/egna/typer.ts.
 * - `teknikregler`: ändrade regler per teknik, för alla kategorier ('') eller en. Saknas raden gäller vårt förslag.
 */
export const EGNA_SCHEMA = `
CREATE TABLE IF NOT EXISTS egna_produkter (
  id text PRIMARY KEY,
  company_id text NOT NULL,
  sku text NOT NULL,
  data jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  dold boolean NOT NULL DEFAULT false,
  skapad_av text,
  skapad_at timestamptz NOT NULL DEFAULT now(),
  andrad_av text,
  andrad_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS egna_produkter_sku ON egna_produkter (lower(sku));
CREATE INDEX IF NOT EXISTS egna_produkter_bolag ON egna_produkter (company_id);

CREATE TABLE IF NOT EXISTS egna_produkt_versioner (
  produkt_id text NOT NULL,
  version integer NOT NULL,
  data jsonb NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (produkt_id, version)
);

CREATE TABLE IF NOT EXISTS egna_produkt_foton (
  id text PRIMARY KEY,
  company_id text NOT NULL,
  data bytea NOT NULL,
  sida integer NOT NULL,
  ruta jsonb NOT NULL,
  uppladdad_av text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS egna_produkt_foton_bolag ON egna_produkt_foton (company_id);

CREATE TABLE IF NOT EXISTS produktkategorier (
  id text PRIMARY KEY,
  company_id text NOT NULL,
  namn text NOT NULL,
  grupp text NOT NULL,
  tekniker jsonb NOT NULL DEFAULT '[]',
  skapad_av text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS produktkategorier_namn ON produktkategorier (company_id, lower(namn));

CREATE TABLE IF NOT EXISTS teknikregler (
  company_id text NOT NULL,
  kategori text NOT NULL DEFAULT '',
  teknik text NOT NULL,
  data jsonb NOT NULL,
  bekraftad_av text,
  bekraftad_at timestamptz,
  andrad_av text,
  andrad_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, kategori, teknik)
);
`;
