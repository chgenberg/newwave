/**
 * Säljmaterialet (New Waves krav 8.1 och 14.3): säljbladen, katalogerna och presentationerna, länkarna de delas med,
 * säljargumenten som en administratör skriver och uppgifterna som står i allt material. Egen fil utan importer: db.ts
 * läser den.
 *
 * Ett dokument sparar bara vad det handlar om och det som ändrats: klubbarna och produkterna (`kalla`), och sidornas
 * ordning, om de är med och deras egna rubriker och texter (`sidor`). Produkternas uppgifter, bilder och priser läses
 * när dokumentet visas, så att en produkt som tagits bort aldrig ligger kvar i det.
 */
export const SALJ_SCHEMA = `
CREATE TABLE IF NOT EXISTS sales_settings (
  company_id text PRIMARY KEY REFERENCES companies(id),
  kontakt text NOT NULL DEFAULT '',
  epost text NOT NULL DEFAULT '',
  telefon text NOT NULL DEFAULT '',
  leveranstid text NOT NULL DEFAULT '',
  leveranstid_de text NOT NULL DEFAULT '',
  villkor_de text NOT NULL DEFAULT '',
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sales_arguments (
  company_id text NOT NULL REFERENCES companies(id),
  slag text NOT NULL,
  ref text NOT NULL,
  sv text[] NOT NULL DEFAULT '{}',
  de text[] NOT NULL DEFAULT '{}',
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, slag, ref)
);
CREATE TABLE IF NOT EXISTS sales_docs (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  slag text NOT NULL,
  titel text NOT NULL,
  club_ids text[] NOT NULL DEFAULT '{}',
  kalla jsonb NOT NULL DEFAULT '{}',
  sidor jsonb NOT NULL DEFAULT '[]',
  pris text NOT NULL DEFAULT 'butik',
  proposal_id text,
  skapad_av text NOT NULL,
  skapare text NOT NULL,
  epost text NOT NULL DEFAULT '',
  kund_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_docs_company ON sales_docs (company_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS sales_docs_proposal ON sales_docs (proposal_id) WHERE proposal_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS sales_links (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id),
  doc_id text NOT NULL REFERENCES sales_docs(id) ON DELETE CASCADE,
  skapad_av text NOT NULL,
  skapare text NOT NULL,
  utgar timestamptz NOT NULL,
  aterkallad_at timestamptz,
  aterkallad_av text,
  visningar int NOT NULL DEFAULT 0,
  visad_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_links_doc ON sales_links (doc_id, created_at DESC);
`;
