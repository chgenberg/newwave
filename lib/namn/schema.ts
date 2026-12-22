/**
 * Namn och nummer på tryckta plagg (New Waves krav U1 2): tillvalet per design och plagg, för alla klubbar (`club_id`
 * tomt) eller en egen inställning för en klubb. Finns ingen rad är tillvalet av, som för alla produkter från innan det
 * fanns. Tillvalet ligger utanför klubbproduktens specifikation, så att underlaget till New Wave och dess avtryck inte
 * ändras av det. Beställarens namn sparas på orderraden (`personlig`), med trycket som det var när ordern lades.
 * Egen fil utan importer: db.ts läser den.
 */
export const NAMN_SCHEMA = `
CREATE TABLE IF NOT EXISTS namn_nummer_val (
  design_id text NOT NULL REFERENCES designs(id) ON DELETE CASCADE,
  sku text NOT NULL,
  club_id text NOT NULL DEFAULT '',
  company_id text NOT NULL REFERENCES companies(id),
  data jsonb NOT NULL,
  andrad_av text,
  andrad_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (design_id, sku, club_id)
);
CREATE INDEX IF NOT EXISTS namn_nummer_val_bolag ON namn_nummer_val (company_id);

ALTER TABLE b2b_order_lines ADD COLUMN IF NOT EXISTS personlig jsonb;
`;
