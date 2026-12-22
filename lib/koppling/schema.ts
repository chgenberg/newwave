/**
 * Kopplingen mot New Wave och andra försäljningskanaler, larmen och exporten. Egen fil utan importer: db.ts läser den.
 *
 * - `koppling_lage`: små värden som kopplingen minns över en omstart, t.ex. hur länge New Wave bett oss vänta.
 * - `nwg_anrop`: ett anrop till New Wave per rad (lib/nwg/anropslogg.ts). Aldrig nycklar eller innehåll.
 * - `larm`: det som behöver en människa och inte syns någon annanstans (lib/koppling/larm.ts).
 * - `kanaler`, `kanal_designer`, `kanal_lankar`, `kanal_status`: försäljningskanalerna (lib/koppling/kanaler.ts).
 * - `exporter`: exporten av bolagets material, i delar (lib/koppling/export.ts).
 */
export const KOPPLING_SCHEMA = `
CREATE TABLE IF NOT EXISTS koppling_lage (
  nyckel text PRIMARY KEY,
  varde jsonb NOT NULL DEFAULT '{}',
  andrad_av text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nwg_anrop (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  mal text NOT NULL,
  metod text NOT NULL,
  vag text NOT NULL,
  status int,
  ms int NOT NULL,
  korrelation text,
  anledning text,
  vem text,
  company_id text,
  club_product_id text,
  fel text
);
CREATE INDEX IF NOT EXISTS nwg_anrop_tid ON nwg_anrop (at DESC);
CREATE INDEX IF NOT EXISTS nwg_anrop_produkt ON nwg_anrop (club_product_id) WHERE club_product_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS larm (
  id bigserial PRIMARY KEY,
  nyckel text NOT NULL,
  company_id text,
  text text NOT NULL,
  lank text,
  antal int NOT NULL DEFAULT 1,
  forst_at timestamptz NOT NULL DEFAULT now(),
  senast_at timestamptz NOT NULL DEFAULT now(),
  klar_at timestamptz,
  klar_av text
);
ALTER TABLE larm ADD COLUMN IF NOT EXISTS over_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS larm_oppna ON larm (nyckel) WHERE klar_at IS NULL;
CREATE INDEX IF NOT EXISTS larm_bolag ON larm (company_id, senast_at DESC) WHERE klar_at IS NULL;

CREATE TABLE IF NOT EXISTS kanaler (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  namn text NOT NULL,
  typ text NOT NULL,
  butik_id text,
  butik_namn text,
  alla boolean NOT NULL DEFAULT false,
  aktiv boolean NOT NULL DEFAULT true,
  lank text,
  nyckel_hash text,
  nyckel_slut text,
  hamtad_at timestamptz,
  skapad_av text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kanaler_bolag ON kanaler (company_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS kanaler_nyckel ON kanaler (nyckel_hash) WHERE nyckel_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS kanal_designer (
  kanal_id text NOT NULL REFERENCES kanaler(id) ON DELETE CASCADE,
  design_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kanal_id, design_id)
);
CREATE INDEX IF NOT EXISTS kanal_designer_design ON kanal_designer (design_id);

CREATE TABLE IF NOT EXISTS kanal_lankar (
  kanal_id text NOT NULL REFERENCES kanaler(id) ON DELETE CASCADE,
  club_id text NOT NULL,
  url text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kanal_id, club_id)
);

CREATE TABLE IF NOT EXISTS kanal_status (
  kanal_id text NOT NULL REFERENCES kanaler(id) ON DELETE CASCADE,
  club_product_id text NOT NULL,
  status text NOT NULL,
  text text,
  extern_id text,
  url text,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kanal_id, club_product_id)
);

CREATE TABLE IF NOT EXISTS exporter (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  design_id text,
  status text NOT NULL DEFAULT 'väntar',
  totalt int NOT NULL DEFAULT 0,
  klara int NOT NULL DEFAULT 0,
  delar jsonb NOT NULL DEFAULT '[]',
  arbete jsonb NOT NULL DEFAULT '[]',
  fel jsonb NOT NULL DEFAULT '[]',
  vem jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  klar_at timestamptz,
  last_till timestamptz
);
ALTER TABLE exporter ADD COLUMN IF NOT EXISTS arbete jsonb NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS exporter_bolag ON exporter (company_id, created_at DESC);
`;
