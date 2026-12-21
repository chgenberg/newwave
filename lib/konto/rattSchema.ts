/**
 * Rättigheter per person och kunder som företag. Körs med resten av schemat i lib/poc/db.ts. Importfri.
 *
 * - `member_rights`: en rättighet som administratören har slagit på eller av för en användare (lib/konto/roller.ts
 *   RATTER). `for_roll` är rollen valet gjordes för: byter användaren roll gäller den nya rollens standard. Ligger för
 *   sig och inte på medlemskapet, eftersom medlemskap från Microsoft Entra skrivs om vid varje inloggning.
 * - `kunder`: en partner eller klubb som företag, med flera användare (`kund_anvandare`) och sina klubbar
 *   (`kund_klubbar`). En användare hör till högst en kund per bolag och når då kundens klubbar i stället för sina egna.
 */
export const RATT_SCHEMA = `
CREATE TABLE IF NOT EXISTS member_rights (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id text NOT NULL REFERENCES companies(id),
  ratt text NOT NULL,
  pa boolean NOT NULL,
  for_roll text NOT NULL,
  satt_av text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, company_id, ratt)
);

CREATE TABLE IF NOT EXISTS kunder (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  typ text NOT NULL DEFAULT 'partner',
  namn text NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS kunder_namn ON kunder (company_id, lower(namn));

CREATE TABLE IF NOT EXISTS kund_anvandare (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id text NOT NULL REFERENCES companies(id),
  kund_id text NOT NULL REFERENCES kunder(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, company_id)
);
CREATE INDEX IF NOT EXISTS kund_anvandare_kund ON kund_anvandare (kund_id);

CREATE TABLE IF NOT EXISTS kund_klubbar (
  kund_id text NOT NULL REFERENCES kunder(id) ON DELETE CASCADE,
  club_id text NOT NULL,
  PRIMARY KEY (kund_id, club_id)
);
`;
