/**
 * Tillägg till beställningarna (lib/b2b/schema.ts): kunden bakom ordern, plagget och trycket på varje rad, spårningen
 * och händelserna, kundernas prislistor och bolagets besked. Bara nya kolumner med standardvärden och nya tabeller.
 * Egen fil utan importer: db.ts läser den.
 *
 * - `b2b_orders.kund_id`: företaget (kunder, lib/konto/rattSchema.ts) ordern hör till; NULL = användarens egen, som
 *   förut. `revision` räknas upp när en order som nekats rättas och bekräftas igen. `sparning`: transportör, kollinummer
 *   och länk.
 * - `b2b_order_lines.plagg`: färgen, New Waves artikelnummer och trycket som de var när ordern bekräftades. Tomt på
 *   äldre rader; då läses de ur klubbprodukten. `saknas`: antalet som inte fanns i lager vid bekräftelsen.
 * - `b2b_order_events`: allt som hänt med ordern. `event_key` är orderflödets id på sitt besked, så att samma besked
 *   två gånger bara räknas en gång.
 * - `b2b_price_lists` med `b2b_price_list_prices` och `b2b_price_list_targets`: prislistor för en kund, en klubb eller
 *   en grupp av dem, ovanpå bolagets prislista. `rabatt` räknas på bolagets pris för artiklar utan eget pris i listan.
 */
export const B2B_TILLAGG_SCHEMA = `
ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS kund_id text;
ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS revision int NOT NULL DEFAULT 1;
ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS sparning jsonb NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS b2b_orders_kund ON b2b_orders (company_id, kund_id) WHERE kund_id IS NOT NULL;

ALTER TABLE b2b_order_lines ADD COLUMN IF NOT EXISTS plagg jsonb NOT NULL DEFAULT '{}';
ALTER TABLE b2b_order_lines ADD COLUMN IF NOT EXISTS saknas int NOT NULL DEFAULT 0;

ALTER TABLE b2b_settings ADD COLUMN IF NOT EXISTS besked_epost text NOT NULL DEFAULT '';
ALTER TABLE b2b_settings ADD COLUMN IF NOT EXISTS mejla_kund boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS b2b_order_events (
  id bigserial PRIMARY KEY,
  order_id text NOT NULL REFERENCES b2b_orders(id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL,
  text text NOT NULL DEFAULT '',
  kalla text NOT NULL DEFAULT 'person',
  av text,
  event_key text UNIQUE,
  detail jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS b2b_order_events_order ON b2b_order_events (order_id, id);

CREATE TABLE IF NOT EXISTS b2b_price_lists (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  namn text NOT NULL,
  rabatt numeric(5, 4) NOT NULL DEFAULT 0,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS b2b_price_lists_company ON b2b_price_lists (company_id);

CREATE TABLE IF NOT EXISTS b2b_price_list_prices (
  list_id text NOT NULL REFERENCES b2b_price_lists(id) ON DELETE CASCADE,
  sku text NOT NULL,
  price numeric(12, 2) NOT NULL,
  min_qty int NOT NULL DEFAULT 1,
  PRIMARY KEY (list_id, sku)
);

CREATE TABLE IF NOT EXISTS b2b_price_list_targets (
  company_id text NOT NULL REFERENCES companies(id),
  typ text NOT NULL,
  mal_id text NOT NULL,
  list_id text NOT NULL REFERENCES b2b_price_lists(id) ON DELETE CASCADE,
  PRIMARY KEY (company_id, typ, mal_id)
);
`;
