/**
 * Tabellerna för konton och bolag. Körs tillsammans med resten av schemat i lib/poc/db.ts (idempotent, med lås).
 *
 * - `companies`: bolagen som arbetar i plattformen (Craft, Merch Mechanics). Data som hör till ett bolag bär dess id.
 * - `users`, `memberships`: en användare, och användarens roll i varje bolag. `source` skiljer roller som kommer från
 *   Microsoft Entra (byts vid varje inloggning) från roller som en administratör har gett (behålls).
 * - `sessions`: inloggningar. Bara en hash av sessionens id lagras. `company_id` är bolaget användaren arbetar i.
 * - `login_links`: engångslänkar för inloggning med e-post. Bara en hash av länkens nyckel lagras.
 * - `external_identities`: kopplingen mellan en användare och kontot hos Entra (utfärdare + subject).
 * - `entra_roles`: vilken roll i vilket bolag en approll eller grupp i Entra ger.
 * - `company_clubs`: vilka klubbar ett bolag arbetar med. En klubb kan höra till flera bolag.
 * - `audit_events`: vem gjorde vad och när (inloggning, inbjudan, rolländring, byte av bolag).
 */
export const KONTO_SCHEMA = `
CREATE TABLE IF NOT EXISTS companies (
  id text PRIMARY KEY,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO companies (id, name) VALUES ('craft', 'Craft'), ('merch-mechanics', 'Merch Mechanics') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text NOT NULL,
  name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'aktiv',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (lower(email));

CREATE TABLE IF NOT EXISTS memberships (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id text NOT NULL REFERENCES companies(id),
  role text NOT NULL,
  source text NOT NULL DEFAULT 'manuell',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, company_id)
);
CREATE INDEX IF NOT EXISTS memberships_company ON memberships (company_id);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id text REFERENCES companies(id),
  via text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS login_links (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  next text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE IF NOT EXISTS external_identities (
  issuer text NOT NULL,
  subject text NOT NULL,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (issuer, subject)
);

CREATE TABLE IF NOT EXISTS entra_roles (
  value text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS company_clubs (
  company_id text NOT NULL REFERENCES companies(id),
  club_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, club_id)
);
CREATE INDEX IF NOT EXISTS company_clubs_club ON company_clubs (club_id);

-- Klubbarna som en säljare, partner eller klubbanvändare når (lib/konto/roller.ts KLUBBSPARR), per bolag.
CREATE TABLE IF NOT EXISTS user_clubs (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id text NOT NULL REFERENCES companies(id),
  club_id text NOT NULL,
  PRIMARY KEY (user_id, company_id, club_id)
);
CREATE INDEX IF NOT EXISTS user_clubs_club ON user_clubs (company_id, club_id);

CREATE TABLE IF NOT EXISTS audit_events (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  user_id text,
  company_id text,
  action text NOT NULL,
  target text,
  detail jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS audit_events_company ON audit_events (company_id, at DESC);
`;
