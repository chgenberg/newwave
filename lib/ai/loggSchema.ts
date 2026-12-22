/**
 * AI-omkopplarna per bolag (lib/ai/lage.ts) och loggen över varje AI-användning (lib/ai/logg.ts). Egen fil utan
 * importer: db.ts läser den.
 *
 * - `ai_bolag`: bolagets val. `av` null = inte valt, då gäller det gemensamma läget (`ai_lage`). `godkanda`: vem hos
 *   New Wave som har godkänt varje funktion.
 * - `ai_anvandning`: en rad per anrop till en modell, och en rad när ett sparat resultat används igen (`antal` räknar
 *   flera på en gång). Aldrig prompten, svaret eller kostnaden. `ref` knyter raden till det som gjordes (utkastet,
 *   läsningen, wordmarket). `godkand_*`: personen som sedan godkände det AI gjort.
 */
export const AI_LOGG_SCHEMA = `
CREATE TABLE IF NOT EXISTS ai_bolag (
  company_id text PRIMARY KEY,
  av boolean,
  funktioner jsonb NOT NULL DEFAULT '{}',
  godkanda jsonb NOT NULL DEFAULT '{}',
  andrad_av text,
  andrad_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_anvandning (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  company_id text,
  funktion text NOT NULL,
  modell text NOT NULL,
  utfall text NOT NULL,
  antal integer NOT NULL DEFAULT 1,
  ms integer,
  vem_id text,
  vem text,
  design_id text,
  club_id text,
  club_product_id text,
  ref text,
  detalj jsonb NOT NULL DEFAULT '{}',
  godkand_av text,
  godkand_namn text,
  godkand_at timestamptz
);
CREATE INDEX IF NOT EXISTS ai_anvandning_bolag ON ai_anvandning (company_id, at DESC, id DESC);
CREATE INDEX IF NOT EXISTS ai_anvandning_design ON ai_anvandning (design_id, at);
CREATE INDEX IF NOT EXISTS ai_anvandning_ref ON ai_anvandning (ref);
`;
