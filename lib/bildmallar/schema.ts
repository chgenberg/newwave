/**
 * Bildmallarna och körningarna (lib/bildmallar). Egen fil utan importer: db.ts läser den.
 *
 * En mall är ett foto med ytor (lib/bildmallar/motor.ts). En körning lägger en design på mallen för många klubbar; varje
 * klubbs bild är en rad i `image_results` med läget "klar", "undantag" (något saknas eller bör ses över) eller
 * "godkand". Bilderna ligger på disk under .data/bildmallar.
 */
export const BILDMALL_SCHEMA = `
CREATE TABLE IF NOT EXISTS image_templates (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  namn text NOT NULL,
  typ text NOT NULL DEFAULT 'studio',
  foto bytea NOT NULL,
  foto_typ text NOT NULL,
  bredd int NOT NULL,
  hojd int NOT NULL,
  ytor jsonb NOT NULL DEFAULT '[]',
  kalla text,
  status text NOT NULL DEFAULT 'utkast',
  skapad_av text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS image_templates_company ON image_templates (company_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS image_runs (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  template_id text NOT NULL REFERENCES image_templates(id) ON DELETE CASCADE,
  design jsonb NOT NULL,
  club_ids text[] NOT NULL,
  skapad_av text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS image_runs_company ON image_runs (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS image_results (
  run_id text NOT NULL REFERENCES image_runs(id) ON DELETE CASCADE,
  club_id text NOT NULL,
  club_name text NOT NULL,
  status text NOT NULL,
  skal text[] NOT NULL DEFAULT '{}',
  fil text,
  godkand_av text,
  godkand_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, club_id)
);

-- Rätten till fotot (krav 16.3): vem som tog det, varifrån det kommer och hur länge det får användas. Tomt för de
-- mallar som redan finns och för New Waves egna foton: inget är okänt eller utgånget förrän någon skriver in det.
ALTER TABLE image_templates ADD COLUMN IF NOT EXISTS fotograf text;
ALTER TABLE image_templates ADD COLUMN IF NOT EXISTS ratt_kalla text;
ALTER TABLE image_templates ADD COLUMN IF NOT EXISTS ratt_till date;
ALTER TABLE image_templates ADD COLUMN IF NOT EXISTS ratt_at timestamptz;
-- En gruppbild (krav 16.6) byggs av andra mallars frilagda produkter: uppställningen den gjordes med.
ALTER TABLE image_templates ADD COLUMN IF NOT EXISTS grupp jsonb;

-- Det som täcker varje produkt i en gruppbild: en gråskalebild i fotots format, vit där produkten inte syns.
CREATE TABLE IF NOT EXISTS image_template_layers (
  template_id text NOT NULL REFERENCES image_templates(id) ON DELETE CASCADE,
  nr int NOT NULL,
  tack bytea NOT NULL,
  PRIMARY KEY (template_id, nr)
);

-- Uppladdad grafik till motiven, med när rätten att använda den bekräftades.
CREATE TABLE IF NOT EXISTS image_graphics (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  namn text NOT NULL,
  data bytea NOT NULL,
  hash text NOT NULL,
  bredd int NOT NULL DEFAULT 0,
  hojd int NOT NULL DEFAULT 0,
  ratt text NOT NULL,
  skapad_av text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS image_graphics_hash ON image_graphics (company_id, hash);
`;
