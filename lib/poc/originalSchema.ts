/**
 * Originalet till en AI-bild som beskurits för hand (lib/poc/beskar.ts): `url` är bilden före den första beskärningen
 * och `beskuren_url` den som används. Raden gäller bara så länge produktens bild är den beskurna. Egen fil utan
 * importer: db.ts läser den.
 */
export const ORIGINAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS poc_ai_original (
  slag text NOT NULL,
  club_product_id text NOT NULL,
  url text NOT NULL,
  beskuren_url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (slag, club_product_id)
);
CREATE INDEX IF NOT EXISTS poc_ai_original_url ON poc_ai_original (url);
`;
