import { query } from "@/lib/poc/db";

/**
 * Klubbregistrets godkända profiler för flödet (lib/poc/build.ts pocClub): klubbar som lagts till för hand eller
 * importerats (t.ex. tyska), och godkända ändringar av registrets klubbar (namn och färger). Bara det godkända används,
 * så en ändring påverkar nya produkter först när någon har granskat den. Hålls i minnet en halv minut, eftersom
 * publiceringen frågar efter tusentals klubbar i rad.
 */

export type Profil = { id: string; source: string; namn?: string; smeknamn?: string; kortnamn?: string; land: string; sport?: string; ort?: string; farger: string[]; logga: boolean };

const TTL = 30_000;
let cache: { at: number; map: Promise<Map<string, Profil>> } | null = null;

async function ladda(): Promise<Map<string, Profil>> {
  const rader = await query<{ club_id: string; source: string; name: string | null; nickname: string | null; short_name: string | null; country: string; sport: string | null; city: string | null; colors: string[] | null; logga: boolean }>(
    `SELECT club_id, source, name, nickname, short_name, country, sport, city, colors, (logo IS NOT NULL) AS logga FROM club_registry
     WHERE status = 'godkand' AND (source <> 'register' OR name IS NOT NULL OR colors IS NOT NULL OR nickname IS NOT NULL OR short_name IS NOT NULL OR logo IS NOT NULL)`,
  );
  return new Map(
    rader.map((r) => [
      r.club_id,
      {
        id: r.club_id,
        source: r.source,
        ...(r.name ? { namn: r.name } : {}),
        ...(r.nickname ? { smeknamn: r.nickname } : {}),
        ...(r.short_name ? { kortnamn: r.short_name } : {}),
        land: r.country,
        ...(r.sport ? { sport: r.sport } : {}),
        ...(r.city ? { ort: r.city } : {}),
        farger: Array.isArray(r.colors) ? r.colors : [],
        logga: r.logga,
      },
    ]),
  );
}

/** De godkända profilerna. Ett fel (t.ex. ingen databas) ger en tom karta: flödet fungerar då som innan registret fanns. */
export async function godkandaProfiler(): Promise<Map<string, Profil>> {
  if (!cache || Date.now() - cache.at > TTL) {
    const map = ladda().catch((e) => {
      console.error("register/profil", e instanceof Error ? e.message : e);
      cache = null;
      return new Map<string, Profil>();
    });
    cache = { at: Date.now(), map };
  }
  return cache.map;
}

/** Glömmer profilerna, så att nästa fråga läser om dem (efter ett godkännande, och i proven). */
export const glomProfiler = () => {
  cache = null;
};

export const loggaAdress = (id: string) => `/api/v1/register/${id}/logga`;
