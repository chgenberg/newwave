/**
 * AI-omkopplaren (lib/ai/lage.ts). Egen fil utan importer: db.ts läser den. En enda rad: är AI avstängd, och vem
 * ändrade det senast.
 */
export const AI_SCHEMA = `
CREATE TABLE IF NOT EXISTS ai_lage (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  av boolean NOT NULL DEFAULT false,
  andrad_av text,
  andrad_at timestamptz
);
ALTER TABLE ai_lage ADD COLUMN IF NOT EXISTS funktioner jsonb NOT NULL DEFAULT '{}';
ALTER TABLE ai_lage ADD COLUMN IF NOT EXISTS markning jsonb NOT NULL DEFAULT '{}';
`;
