/** Tabellen för klubbmaterialets godkännanden (lib/poc/material.ts). Egen fil utan importer: db.ts läser den. */
export const MATERIAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS poc_material_godkant (
  draft_id text NOT NULL,
  format text NOT NULL,
  approved_by text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (draft_id, format)
);
`;
