/**
 * Inläst försäljning (New Waves krav U2 13.3 och 13.6): historiken från en fil eller ett annat system, bredvid ordrarna
 * som läggs i Next Wave. Egen fil utan importer: lib/poc/db.ts läser den. Bara nya tabeller och index.
 *
 * - `salj_kallor`: ett anslutet system med sin nyckel (sparas bara som hash).
 * - `salj_inlasningar`: en fil, eller ett dygn av anrop från ett anslutet system. Ångras den tas dess rader bort, och
 *   raden här står kvar som historik.
 * - `salj_rader`: en såld rad. Bara datum, ordernummer, klubb, artikel, antal och belopp (exklusive moms) sparas –
 *   aldrig vem som köpt. `omgang` är filen eller anropet raden kom i. `nyckel` säger vilken rad det är, och högst en
 *   rad per nyckel är `aktiv`: samma rad kan därför aldrig räknas två gånger (lib/forsaljning/inlasning.ts).
 *   `artikel_namn` är artikelns namn i Next Wave när den är ihopparad, och `hoppad` en rad som inte ska räknas (frakt).
 * - `salj_par`: vad ett klubbnamn eller en artikel i filerna betyder, när någon har rättat det. Gäller också nästa fil.
 *   `val`: "par" (det är `mal`), "egen" (artikeln behåller sitt namn) eller "hoppa" (raderna räknas inte).
 */
export const FORSALJNING_SCHEMA = `
CREATE TABLE IF NOT EXISTS salj_kallor (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  namn text NOT NULL,
  nyckel_hash text NOT NULL,
  nyckel_slut text NOT NULL,
  aktiv boolean NOT NULL DEFAULT true,
  senast_at timestamptz,
  skapad_av text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS salj_kallor_nyckel ON salj_kallor (nyckel_hash);
CREATE INDEX IF NOT EXISTS salj_kallor_bolag ON salj_kallor (company_id, created_at);

CREATE TABLE IF NOT EXISTS salj_inlasningar (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  kalla_id text REFERENCES salj_kallor(id) ON DELETE SET NULL,
  namn text NOT NULL,
  dag date,
  rubriker text,
  kolumner jsonb NOT NULL DEFAULT '{}',
  resultat jsonb NOT NULL DEFAULT '{}',
  fel jsonb NOT NULL DEFAULT '[]',
  skapad_av text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  angrad_av text,
  angrad_at timestamptz
);
CREATE INDEX IF NOT EXISTS salj_inlasningar_bolag ON salj_inlasningar (company_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS salj_inlasningar_dygn ON salj_inlasningar (kalla_id, dag) WHERE kalla_id IS NOT NULL AND angrad_at IS NULL;

CREATE TABLE IF NOT EXISTS salj_rader (
  id bigserial PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  inlasning_id text NOT NULL REFERENCES salj_inlasningar(id) ON DELETE CASCADE,
  omgang text NOT NULL,
  radnr int NOT NULL,
  dag date NOT NULL,
  ordernr text,
  klubb_text text NOT NULL,
  klubb_nyckel text NOT NULL,
  artikel_text text NOT NULL,
  artikel_nyckel text NOT NULL,
  titel text NOT NULL,
  storlek text,
  farg text,
  antal int NOT NULL,
  belopp numeric(14, 2),
  avbruten boolean NOT NULL DEFAULT false,
  club_id text,
  sku text,
  artikel_namn text,
  hoppad boolean NOT NULL DEFAULT false,
  nyckel text NOT NULL DEFAULT '',
  aktiv boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS salj_rader_en_gang ON salj_rader (company_id, nyckel) WHERE aktiv;
CREATE INDEX IF NOT EXISTS salj_rader_senaste ON salj_rader (company_id, nyckel, id);
CREATE INDEX IF NOT EXISTS salj_rader_dag ON salj_rader (company_id, dag) WHERE aktiv AND club_id IS NOT NULL AND NOT avbruten AND NOT hoppad;
CREATE INDEX IF NOT EXISTS salj_rader_inlasning ON salj_rader (inlasning_id);
CREATE INDEX IF NOT EXISTS salj_rader_klubb ON salj_rader (company_id, klubb_nyckel);
CREATE INDEX IF NOT EXISTS salj_rader_artikel ON salj_rader (company_id, artikel_nyckel);
CREATE INDEX IF NOT EXISTS salj_rader_order ON salj_rader (company_id, ordernr) WHERE ordernr IS NOT NULL;

CREATE TABLE IF NOT EXISTS salj_par (
  company_id text NOT NULL REFERENCES companies(id),
  typ text NOT NULL,
  nyckel text NOT NULL,
  text text NOT NULL,
  val text NOT NULL,
  mal text,
  satt_av text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, typ, nyckel)
);

-- Dagen en beställning räknas till: när den bekräftades. Samma uttryck som i lib/forsaljning/rader.ts.
CREATE INDEX IF NOT EXISTS b2b_orders_forsaljning ON b2b_orders (company_id, coalesce(bekraftad_at, created_at));
CREATE INDEX IF NOT EXISTS b2b_orders_extern ON b2b_orders (extern_ref) WHERE extern_ref IS NOT NULL;
-- Ordernumret i en annan webbshop, oavsett vilken: för att inte räkna en inläst order som redan finns.
CREATE INDEX IF NOT EXISTS orders_extern ON orders (external_ref) WHERE external_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS b2b_orders_klubb ON b2b_orders (club_id, created_at DESC);
`;
