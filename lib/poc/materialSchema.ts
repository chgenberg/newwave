/**
 * Tabellen för klubbmaterialets godkännanden (lib/poc/material.ts). Egen fil utan importer: db.ts läser den.
 * `stampel` är avtrycket av innehållet som godkändes (lib/poc/stampel.ts); rader från innan stämpeln fanns har ingen.
 */
export const MATERIAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS poc_material_godkant (
  draft_id text NOT NULL,
  format text NOT NULL,
  approved_by text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (draft_id, format)
);
ALTER TABLE poc_material_godkant ADD COLUMN IF NOT EXISTS stampel text;
`;
