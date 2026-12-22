/**
 * Inställningarna per bolag (New Waves krav 14.2, 14.5): vilka produkter som är valbara. Bara det som är avvalt står
 * här; en produkt utan rad är valbar, så att nya plagg ur sortimentet syns direkt och ett bolag utan inställning har
 * alla. `bolag_publicering`: vart bolaget publicerar (lib/bolag/publicering.ts); utan rad är kanalen på. Klubbarna per bolag står i `company_clubs` (lib/konto/schema.ts). Egen fil utan importer: db.ts läser den.
 */
export const BOLAG_SCHEMA = `
CREATE TABLE IF NOT EXISTS bolag_produkter (
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  sku text NOT NULL,
  valbar boolean NOT NULL DEFAULT true,
  satt_av text,
  satt_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, sku)
);

CREATE TABLE IF NOT EXISTS bolag_publicering (
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kanal text NOT NULL,
  pa boolean NOT NULL DEFAULT true,
  satt_av text,
  satt_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, kanal)
);
`;
