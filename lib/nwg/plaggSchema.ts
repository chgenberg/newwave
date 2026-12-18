/** Plaggens ytor, hinder och mått som administreras i Crafts dashboard (lib/nwg/plaggAdmin.ts). Egen fil utan importer: db.ts läser den. */
export const PLAGG_SCHEMA = `
CREATE TABLE IF NOT EXISTS nwg_plagg_admin (
  nr text PRIMARY KEY,
  data jsonb NOT NULL,
  andrad_av text,
  andrad_at timestamptz NOT NULL DEFAULT now()
);
`;
