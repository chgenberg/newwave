/**
 * Konton som en administratör har stängt av tillfälligt, per bolag (lib/konto/repo.ts `stangAvKonto`). Egen tabell och
 * inte en kolumn på medlemskapet, eftersom medlemskap från Microsoft Entra skrivs om vid varje inloggning: då skulle
 * den avstängda släppas in igen. Egen fil utan importer: db.ts läser den.
 */
export const AVSTANGD_SCHEMA = `
CREATE TABLE IF NOT EXISTS medlem_avstangd (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id text NOT NULL REFERENCES companies(id),
  avstangd_av text,
  avstangd_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, company_id)
);
`;
