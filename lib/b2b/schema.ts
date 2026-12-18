/**
 * Beställningsmodulen för bulk och B2B (New Waves krav 11 och 15): en orderlogik för personalen, klubbarna och
 * partnerna (lib/b2b/order.ts). Egen fil utan importer: db.ts läser den.
 *
 * Läget: "utkast" (sparad, inte bekräftad), "att_godkanna" (bekräftad av en klubb eller partner, väntar på
 * personalen), "bekraftad" (klar att skicka till New Waves orderflöde), "skickad" (orderflödet har tagit emot den),
 * "avvikelse" (orderflödet sa nej eller något saknas), "levererad", "avbruten".
 */
export const B2B_SCHEMA = `
CREATE TABLE IF NOT EXISTS b2b_orders (
  id text PRIMARY KEY,
  number text NOT NULL UNIQUE,
  company_id text NOT NULL REFERENCES companies(id),
  club_id text NOT NULL,
  club_name text NOT NULL,
  kanal text NOT NULL,
  skapad_av text NOT NULL,
  status text NOT NULL DEFAULT 'utkast',
  leverans jsonb NOT NULL DEFAULT '{}',
  referens text,
  notering text,
  netto numeric(12, 2) NOT NULL DEFAULT 0,
  pris_saknas boolean NOT NULL DEFAULT false,
  bekraftad_av text,
  bekraftad_at timestamptz,
  godkand_av text,
  godkand_at timestamptz,
  skickad_at timestamptz,
  extern_ref text,
  forsok int NOT NULL DEFAULT 0,
  avvikelse text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS b2b_orders_company ON b2b_orders (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS b2b_orders_status ON b2b_orders (status) WHERE status IN ('att_godkanna', 'bekraftad', 'avvikelse');
CREATE SEQUENCE IF NOT EXISTS b2b_order_number START 100001;

CREATE TABLE IF NOT EXISTS b2b_order_lines (
  id text PRIMARY KEY,
  order_id text NOT NULL REFERENCES b2b_orders(id) ON DELETE CASCADE,
  pos int NOT NULL,
  club_product_id text NOT NULL REFERENCES club_products(id),
  sku text NOT NULL,
  title text NOT NULL,
  size text,
  qty int NOT NULL,
  unit_price numeric(12, 2),
  min_qty int NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS b2b_order_lines_order ON b2b_order_lines (order_id, pos);

-- Bolagets priser per artikel för bulk och B2B (New Waves prislista, när den finns), och minsta antal.
CREATE TABLE IF NOT EXISTS b2b_prices (
  company_id text NOT NULL REFERENCES companies(id),
  sku text NOT NULL,
  price numeric(12, 2) NOT NULL,
  min_qty int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, sku)
);

-- Bolagets villkor: rabatt mot klubbshoppens pris när artikeln saknar pris i prislistan, minsta antal per artikel,
-- beloppet över vilket en klubbs eller partners order godkänns av personalen, och villkorstexten i sammanställningen.
CREATE TABLE IF NOT EXISTS b2b_settings (
  company_id text PRIMARY KEY REFERENCES companies(id),
  rabatt numeric(5, 4) NOT NULL DEFAULT 0.35,
  min_qty int NOT NULL DEFAULT 10,
  godkann_over numeric(12, 2) NOT NULL DEFAULT 0,
  villkor text NOT NULL DEFAULT 'Priserna är exklusive moms och frakt. Leverans 2–4 veckor efter bekräftelse. Tryck och stick görs på beställning och går inte att returnera.',
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;
