/**
 * AI-märkningen per bolag, adressen för frågor om AI och anmälningarna om fel eller saknad märkning (lib/ai/bolag.ts).
 * Egen fil utan importer: db.ts läser den. Saknar bolaget en rad gäller den gemensamma inställningen (ai_lage).
 */
export const AI_MARKNING_SCHEMA = `
CREATE TABLE IF NOT EXISTS ai_markning (
  company_id text PRIMARY KEY,
  markning jsonb,
  kontakt text,
  andrad_av text,
  andrad_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_anmalan (
  id bigserial PRIMARY KEY,
  company_id text NOT NULL,
  sida text NOT NULL,
  ref text,
  club_id text,
  club_name text,
  meddelande text NOT NULL,
  epost text,
  at timestamptz NOT NULL DEFAULT now(),
  klar_at timestamptz,
  klar_av text
);
CREATE INDEX IF NOT EXISTS ai_anmalan_bolag ON ai_anmalan (company_id, at DESC);
`;
