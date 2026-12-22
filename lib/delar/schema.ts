/**
 * Ändringarna av tryckets delar (New Waves krav U2 3.3), per design: för alla klubbar (`club_id` tomt) eller en klubb.
 * Varje sparning är en egen rad; den senaste som inte är ångrad gäller. `data` null = klubben följer den för alla. Finns
 * ingen rad ritas designen som mallen, som för alla designer från innan det gick att ändra. Produkterna bär ändringen de
 * skapades med i sin egen specifikation, så att de ritas och trycks likadant för alltid.
 * Egen fil utan importer: db.ts läser den.
 */
export const DELAR_SCHEMA = `
CREATE TABLE IF NOT EXISTS tryckdelar (
  id bigserial PRIMARY KEY,
  design_id text NOT NULL REFERENCES designs(id) ON DELETE CASCADE,
  club_id text NOT NULL DEFAULT '',
  company_id text NOT NULL REFERENCES companies(id),
  data jsonb,
  av text,
  at timestamptz NOT NULL DEFAULT now(),
  angrad boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS tryckdelar_design ON tryckdelar (design_id, club_id, id);
`;
