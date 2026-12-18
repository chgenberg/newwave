/**
 * Klubbregistret i databasen (New Waves krav 2): varje lag, klubb, förbund och event med typ, smeknamn, land, färger
 * och vem som godkände dem. De skrapade svenska klubbarna (registrets index, lib/newwave/clubRegistry.ts) synkas in med
 * sina grunduppgifter i `reg_*`; det som ändras här läggs i egna kolumner, så att en ny skrapning aldrig skriver över
 * en granskad uppgift. Klubbar som läggs till för hand eller importeras (t.ex. tyska) finns bara här.
 *
 * Läget: "ny" (inte granskad), "godkand", "andrad" (ändrad efter godkännandet och väntar på en ny granskning),
 * "avvisad".
 */
export const REGISTER_SCHEMA = `
CREATE TABLE IF NOT EXISTS club_registry (
  club_id text PRIMARY KEY,
  source text NOT NULL DEFAULT 'register',
  reg_name text,
  reg_sport text,
  reg_county text,
  reg_municipality text,
  reg_host text,
  reg_colors jsonb,
  kind text NOT NULL DEFAULT 'klubb',
  name text,
  nickname text,
  short_name text,
  country text NOT NULL DEFAULT 'SE',
  sport text,
  city text,
  website text,
  colors jsonb,
  fonts jsonb,
  logo bytea,
  logo_type text,
  note text,
  status text NOT NULL DEFAULT 'ny',
  approved_by text,
  approved_at timestamptz,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS club_registry_status ON club_registry (status);
CREATE INDEX IF NOT EXISTS club_registry_country ON club_registry (country, kind);

CREATE TABLE IF NOT EXISTS club_registry_log (
  id bigserial PRIMARY KEY,
  club_id text NOT NULL,
  action text NOT NULL,
  user_id text,
  changes jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS club_registry_log_club ON club_registry_log (club_id, at DESC);

CREATE TABLE IF NOT EXISTS register_meta (
  key text PRIMARY KEY,
  value text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
`;
