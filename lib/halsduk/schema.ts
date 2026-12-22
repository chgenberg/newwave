/**
 * Den stickade halsduken i klubbflödet (New Waves krav U1 2, U1 2.4, U2 12), per bolag. Utan rader är allt som förut:
 * halsduken är dold i flödet, stickas i klubbens egna färger och inga ord är spärrade.
 *
 * - `halsduk_val`: om halsduken går att välja i flödet, och färgpaketet och nivån som gäller för nya halsdukar.
 * - `garnpaket`: stickeriets färgpaket. En ändring blir en ny version, och en produkt bär versionen den stickades med,
 *   så att en ändrad garnkarta aldrig ändrar en stickfil som redan finns.
 * - `halsduk_nivaer`: komplexitetsnivåerna, och vilka färgpaket som hör till var och en.
 * - `halsdukar`: halsdukar ur halsduksagenten och halsduksgeneratorn, sparade på servern under bolaget.
 * - `sparrade_ord`: ord som inte får stickas eller tryckas i kundens namn och texter.
 *
 * Egen fil utan importer: db.ts läser den.
 */
export const HALSDUK_SCHEMA = `
CREATE TABLE IF NOT EXISTS halsduk_val (
  company_id text PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  i_flodet boolean NOT NULL DEFAULT false,
  paket_id text,
  niva_id text,
  satt_av text,
  satt_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS garnpaket (
  id text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  namn text NOT NULL,
  data jsonb NOT NULL,
  borttagen boolean NOT NULL DEFAULT false,
  satt_av text,
  satt_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, version)
);
CREATE INDEX IF NOT EXISTS garnpaket_bolag ON garnpaket (company_id);

CREATE TABLE IF NOT EXISTS halsduk_nivaer (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  namn text NOT NULL,
  data jsonb NOT NULL,
  pos integer NOT NULL DEFAULT 0,
  satt_av text,
  satt_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS halsduk_nivaer_bolag ON halsduk_nivaer (company_id);

CREATE TABLE IF NOT EXISTS halsdukar (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  namn text NOT NULL,
  klubb text NOT NULL,
  klubb_namn text NOT NULL,
  data jsonb NOT NULL,
  rapport jsonb,
  framsida bytea,
  baksida bytea,
  version integer NOT NULL DEFAULT 1,
  skapad_av text REFERENCES users(id) ON DELETE SET NULL,
  andrad_av text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Designen som halsduken publiceras med i klubbflödet, och halsdukens version i den.
ALTER TABLE halsdukar ADD COLUMN IF NOT EXISTS design_id text;
ALTER TABLE halsdukar ADD COLUMN IF NOT EXISTS design_version integer;
CREATE INDEX IF NOT EXISTS halsdukar_bolag ON halsdukar (company_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS sparrade_ord (
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  nyckel text NOT NULL,
  ord text NOT NULL,
  satt_av text,
  satt_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, nyckel)
);
`;
