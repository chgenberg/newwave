import { query } from "@/lib/poc/db";
import type { Typ } from "./typer";

/**
 * Klubbregistrets godkända profiler för flödet (lib/poc/build.ts pocClub): klubbar som lagts till för hand eller
 * importerats (t.ex. tyska), och godkända ändringar av registrets klubbar (namn, färger, märke, typsnitt, smeknamn).
 * Bara det godkända används, så en ändring påverkar nya produkter först när någon har granskat den – och medan den
 * väntar gäller den profil som godkändes senast (`approved`, ./profilSchema.ts). En avvisad klubb har ingen profil och
 * går inte att välja (`avvisade`). Hålls i minnet en halv minut, eftersom publiceringen frågar efter tusentals klubbar
 * i rad.
 */

export type Typsnitt = { heading?: string; body?: string };

export type Profil = {
  id: string;
  source: string;
  typ: Typ;
  namn?: string;
  smeknamn?: string;
  kortnamn?: string;
  land: string;
  sport?: string;
  ort?: string;
  farger: string[];
  typsnitt?: Typsnitt;
  /** Ett uppladdat märke finns (som bild). */
  logga: boolean;
  /** Det godkända vektormärkets nyckel i club_marks. */
  marke?: string;
  godkandAt?: string;
  /** Klubbens egna rättelser (klubbportalen) som de var när profilen godkändes, så att det senaste gäller. */
  vid?: { colors?: string[]; names?: { name1?: string; name2?: string } };
};

const TTL = 30_000;
type Laddat = { profiler: Map<string, Profil>; avvisade: Set<string> };
let cache: { at: number; allt: Promise<Laddat> } | null = null;

/** Uppgifterna som sparas i `approved` när en klubb godkänns: raden som den ser ut just då. */
export const GODKANT_JSON = `jsonb_build_object('typ', kind, 'namn', name, 'smeknamn', nickname, 'kortnamn', short_name, 'land', country, 'sport', sport,
  'ort', city, 'farger', colors, 'typsnitt', fonts, 'logga', logo IS NOT NULL, 'marke', mark_hash)`;

type Rad = {
  club_id: string;
  source: string;
  status: string;
  at: Date | null;
  data: { typ?: string; namn?: string | null; smeknamn?: string | null; kortnamn?: string | null; land?: string | null; sport?: string | null; ort?: string | null; farger?: unknown; typsnitt?: Typsnitt | null; logga?: boolean; marke?: string | null; vid?: Profil["vid"] | null };
  vektor: boolean;
};

async function ladda(): Promise<Laddat> {
  const rader = await query<Rad>(
    `SELECT r.club_id, r.source, r.status, r.approved_at AS at, d.data, (m.svg IS NOT NULL) AS vektor
     FROM club_registry r
     CROSS JOIN LATERAL (SELECT coalesce(r.approved, ${GODKANT_JSON}) AS data) d
     LEFT JOIN club_marks m ON m.club_id = r.club_id AND m.hash = d.data->>'marke' AND m.approved_at IS NOT NULL
     WHERE r.status = 'avvisad' OR ((r.status = 'godkand' OR r.approved IS NOT NULL) AND (r.source <> 'register'
       OR coalesce(d.data->>'namn', d.data->>'smeknamn', d.data->>'kortnamn', d.data->>'marke') IS NOT NULL
       OR jsonb_typeof(d.data->'farger') = 'array' OR jsonb_typeof(d.data->'typsnitt') = 'object' OR d.data->>'logga' = 'true'))`,
  );
  const profiler = new Map<string, Profil>();
  const avvisade = new Set<string>();
  for (const r of rader) {
    if (r.status === "avvisad") {
      avvisade.add(r.club_id);
      continue;
    }
    const d = r.data;
    const t = d.typsnitt && (d.typsnitt.heading || d.typsnitt.body) ? d.typsnitt : null;
    profiler.set(r.club_id, {
      id: r.club_id,
      source: r.source,
      typ: (d.typ as Typ) ?? "klubb",
      ...(d.namn ? { namn: d.namn } : {}),
      ...(d.smeknamn ? { smeknamn: d.smeknamn } : {}),
      ...(d.kortnamn ? { kortnamn: d.kortnamn } : {}),
      land: d.land || "SE",
      ...(d.sport ? { sport: d.sport } : {}),
      ...(d.ort ? { ort: d.ort } : {}),
      farger: Array.isArray(d.farger) ? (d.farger as string[]) : [],
      ...(t ? { typsnitt: t } : {}),
      logga: Boolean(d.logga),
      ...(d.marke && r.vektor ? { marke: d.marke } : {}),
      ...(r.at ? { godkandAt: new Date(r.at).toISOString() } : {}),
      ...(d.vid ? { vid: d.vid } : {}),
    });
  }
  return { profiler, avvisade };
}

function allt(): Promise<Laddat> {
  if (!cache || Date.now() - cache.at > TTL) {
    const p = ladda().catch((e) => {
      console.error("register/profil", e instanceof Error ? e.message : e);
      cache = null;
      return { profiler: new Map<string, Profil>(), avvisade: new Set<string>() };
    });
    cache = { at: Date.now(), allt: p };
  }
  return cache.allt;
}

/** De godkända profilerna. Ett fel (t.ex. ingen databas) ger en tom karta: flödet fungerar då som innan registret fanns. */
export const godkandaProfiler = async (): Promise<Map<string, Profil>> => (await allt()).profiler;

/** Klubbarna som avvisats i registret: de går inte att välja, förhandsvisa eller publicera för. */
export const avvisade = async (): Promise<Set<string>> => (await allt()).avvisade;

/** Glömmer profilerna, så att nästa fråga läser om dem (efter ett godkännande, och i proven). */
export const glomProfiler = () => {
  cache = null;
};

/** Märkets adress. Med `marke` är det just det märket (./marke.ts), och adressen kan sparas för alltid. */
export const loggaAdress = (id: string, marke?: string) => `/api/v1/register/${id}/logga${marke ? `?v=${marke}` : ""}`;
