/**
 * Klubbprofilen genom designflödet (New Waves krav U2 2.1–2.4 och 4.1–4.3). Klubbregistret (./schema.ts) har klubbens
 * uppgifter och granskningen; här ligger det som flödet ritar med:
 *
 * - `club_registry.approved`: uppgifterna som de såg ut när de senast godkändes. En ändring som väntar på granskning
 *   påverkar därför ingenting förrän den är godkänd, och den förra godkända profilen gäller under tiden. Saknas värdet
 *   (godkänt innan kolumnen fanns) gäller raden själv när läget är "godkand", precis som förut.
 * - `club_registry.company_id`: bolaget som lagt till eller importerat klubben. Då ser bara det bolaget den. Utan bolag är
 *   klubben gemensam, som registrets index och allt som lagts till innan kolumnen fanns.
 * - `club_registry.mark_url`: märkets adress ur en importerad fil. Den hämtas bara när någon klickar (./hamta.ts).
 * - `club_marks`: klubbmärkena som laddats upp, med originalet, vektorn som trycks och vem som bekräftade rätten.
 * - `club_profile_versions`: klubben som en produkt ritades med. Innehållet är sin egen nyckel, så en rad ändras aldrig.
 * - `club_fonts`: typsnittsfiler som klubbarna har rätt till, på namnet som står i klubbens profil. Rätten är given till
 *   bolaget som laddade upp filen (`company_id`), och bara det bolaget använder den.
 *
 * Bara tillägg: inga befintliga rader skrivs om.
 */
export const KLUBBPROFIL_SCHEMA = `
ALTER TABLE club_registry ADD COLUMN IF NOT EXISTS approved jsonb;
ALTER TABLE club_registry ADD COLUMN IF NOT EXISTS mark_hash text;
ALTER TABLE club_registry ADD COLUMN IF NOT EXISTS mark_url text;
ALTER TABLE club_registry ADD COLUMN IF NOT EXISTS company_id text;
CREATE INDEX IF NOT EXISTS club_registry_company ON club_registry (company_id) WHERE company_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS club_marks (
  hash text NOT NULL,
  club_id text NOT NULL,
  original bytea NOT NULL,
  original_type text NOT NULL,
  svg text,
  png bytea,
  method text NOT NULL DEFAULT '',
  mismatch real,
  colors jsonb,
  problem text,
  rights_by text NOT NULL,
  rights_at timestamptz NOT NULL DEFAULT now(),
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (club_id, hash)
);

CREATE TABLE IF NOT EXISTS club_profile_versions (
  hash text PRIMARY KEY,
  club_id text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS club_profile_versions_club ON club_profile_versions (club_id, created_at DESC);

CREATE TABLE IF NOT EXISTS club_fonts (
  company_id text NOT NULL,
  key text NOT NULL,
  hash text NOT NULL,
  name text NOT NULL,
  data bytea NOT NULL,
  rights_by text NOT NULL,
  rights_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, key, hash)
);
CREATE INDEX IF NOT EXISTS club_fonts_hash ON club_fonts (hash);

-- Priset i euro för klubbar i Tyskland (prisIValutan i lib/sprak.ts). Tomt = inget pris visas; kronor räknas aldrig om.
ALTER TABLE club_products ADD COLUMN IF NOT EXISTS price_eur numeric(12, 2);
`;
