import { query } from "@/lib/poc/db";

/**
 * Tillvalen för bolagets anrop till New Wave, som en administratör ändrar på integrationssidan utan ny byggning.
 *
 * `extrafalt`: designens version och tryckets färger (hex och PMS) följer med i anropets data. Avstängt från början:
 * New Wave har inte sagt att deras API tar emot fält det inte känner till. I underlaget som laddas ner finns de alltid.
 */

export type Tillval = { extrafalt: boolean };
const nyckel = (bolag: string) => `nwg-tillval:${bolag}`;

export async function tillval(bolag: string): Promise<Tillval> {
  const [r] = await query<{ varde: Partial<Tillval> }>("SELECT varde FROM koppling_lage WHERE nyckel = $1", [nyckel(bolag)]);
  return { extrafalt: r?.varde.extrafalt === true };
}

export async function sattTillval(bolag: string, v: Partial<Tillval>, vem: string): Promise<Tillval> {
  const ny = { ...(await tillval(bolag)), ...(typeof v.extrafalt === "boolean" ? { extrafalt: v.extrafalt } : {}) };
  await query("INSERT INTO koppling_lage (nyckel, varde, andrad_av) VALUES ($1, $2, $3) ON CONFLICT (nyckel) DO UPDATE SET varde = EXCLUDED.varde, andrad_av = EXCLUDED.andrad_av, updated_at = now()", [nyckel(bolag), JSON.stringify(ny), vem]);
  return ny;
}
