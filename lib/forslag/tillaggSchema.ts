/**
 * Förslag till en ny kund och kundens svar (New Waves krav 14.3). Bara tillägg: äldre förslag är skickade, ur klubbens
 * publicerade sortiment, precis som förut. Egen fil utan importer: db.ts läser den.
 *
 * En ny kund ligger här och inte i klubbregistret förrän någon gör förslaget till en klubbkollektion. Mockuperna i
 * förslaget ligger i `varor` och är aldrig klubbprodukter: de räknas inte i översikten och skickas inte till New Wave.
 */
export const FORSLAG_TILLAGG_SCHEMA = `
CREATE TABLE IF NOT EXISTS proposal_customers (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  typ text NOT NULL,
  namn text NOT NULL,
  land text NOT NULL DEFAULT 'SE',
  farger text[] NOT NULL DEFAULT '{}',
  marke text,
  profil text,
  skapad_av text NOT NULL,
  kund_id text,
  klubb_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS proposal_customers_company ON proposal_customers (company_id, created_at DESC);
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS lage text NOT NULL DEFAULT 'skickat';
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS varor jsonb;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS val jsonb;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS customer_id text;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS epost text NOT NULL DEFAULT '';
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS aterkallad_at timestamptz;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS kollektion_at timestamptz;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS kollektion_av text;
CREATE TABLE IF NOT EXISTS proposal_replies (
  id text PRIMARY KEY,
  proposal_id text NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  company_id text NOT NULL REFERENCES companies(id),
  svar text NOT NULL,
  kommentar text NOT NULL DEFAULT '',
  varor jsonb NOT NULL DEFAULT '[]',
  sedd_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE proposal_replies ADD COLUMN IF NOT EXISTS personal_sedd_at timestamptz;
CREATE INDEX IF NOT EXISTS proposal_replies_proposal ON proposal_replies (proposal_id, created_at DESC);
`;
