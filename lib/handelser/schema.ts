/**
 * Händelseloggen per design och kollektion (lib/handelser/logg.ts). Egen fil utan importer: db.ts läser den.
 */
export const HANDELSE_SCHEMA = `
CREATE TABLE IF NOT EXISTS design_events (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  company_id text,
  design_id text,
  club_id text,
  club_product_id text,
  handelse text NOT NULL,
  vem_id text,
  vem text,
  ai jsonb,
  detalj jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS design_events_design ON design_events (design_id, at);
CREATE INDEX IF NOT EXISTS design_events_produkt ON design_events (club_product_id, at);
CREATE INDEX IF NOT EXISTS design_events_bolag ON design_events (company_id, at DESC);
`;
