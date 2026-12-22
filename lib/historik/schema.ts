/**
 * Läsnycklarna till historik-API:et (lib/historik/nycklar.ts). Egen fil utan importer: db.ts läser den. Bara nyckelns
 * hash sparas; `slut` är dess fyra sista tecken, så att den går att känna igen i listan. En återkallad nyckel ligger
 * kvar med vem och när.
 */
export const HISTORIK_SCHEMA = `
CREATE TABLE IF NOT EXISTS historik_nycklar (
  id text PRIMARY KEY,
  company_id text NOT NULL,
  namn text NOT NULL,
  hash text NOT NULL UNIQUE,
  slut text NOT NULL,
  skapad_av text,
  skapad_at timestamptz NOT NULL DEFAULT now(),
  anvand_at timestamptz,
  aterkallad_av text,
  aterkallad_at timestamptz
);
CREATE INDEX IF NOT EXISTS historik_nycklar_bolag ON historik_nycklar (company_id, skapad_at);
`;
