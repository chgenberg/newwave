/**
 * Säljarens förslag till en kund (New Waves krav 14.3): ett urval ur klubbens godkända sortiment med priser och ett
 * meddelande, som delas med en signerad länk och som PDF (lib/forslag/forslag.ts). Egen fil utan importer: db.ts läser den.
 */
export const FORSLAG_SCHEMA = `
CREATE TABLE IF NOT EXISTS proposals (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  club_id text NOT NULL,
  club_name text NOT NULL,
  skapad_av text NOT NULL,
  saljare text NOT NULL,
  rubrik text NOT NULL,
  meddelande text NOT NULL DEFAULT '',
  produkter text[] NOT NULL,
  visad_at timestamptz,
  visningar int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Priserna kan utelämnas, och förslaget hör till företaget den som gjorde det tillhör (lib/konto/kund.ts).
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS visa_priser boolean NOT NULL DEFAULT true;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS kund_id text;
CREATE INDEX IF NOT EXISTS proposals_company ON proposals (company_id, created_at DESC);
`;
