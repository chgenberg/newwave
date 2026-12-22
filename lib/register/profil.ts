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
  /** Det godkända märkets nyckel i club_marks när det bara finns som bild. */
  bild?: string;
  /** Det godkända vektormärkets nyckel i club_marks. */
  marke?: string;
  godkandAt?: string;
  /** Klubbens egna rättelser (klubbportalen) som de var när profilen godkändes, så att det senaste gäller. */
  vid?: { colors?: string[]; names?: { name1?: string; name2?: string } };
};

const TTL = 30_000;
/** En klubb vars märke, eller hela profil, väntar på granskning. `vektor`: märket går att trycka så fort det godkänns. */
export type Vantande = Pick<Profil, "id" | "typ" | "land" | "sport" | "ort" | "smeknamn"> & { namn?: string; farger: string[]; egen: boolean; marke?: string; logga: boolean; vektor: boolean };
type Laddat = { profiler: Map<string, Profil>; avvisade: Set<string> };
/** Delas av sidorna, serveråtgärderna och routes (som kan ha var sin kopia av modulen), så att ett godkännande syns direkt överallt. */
const delat = globalThis as { registerProfiler?: { at: number; allt: Promise<Laddat> } | null; registerSenast?: Laddat };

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
  /** Märket är uppladdat men inte godkänt, och ersatte ett godkänt som inte är sparat för sig. */
  annat: boolean;
  finns: boolean;
};

async function ladda(): Promise<Laddat> {
  const rader = await query<Rad>(
    `SELECT r.club_id, r.source, r.status, r.approved_at AS at, d.data, (m.svg IS NOT NULL) AS vektor, (m.hash IS NOT NULL) AS finns,
       r.mark_hash IS DISTINCT FROM (d.data->>'marke') AS annat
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
      // Bilden på raden är klubbens senaste: hör den till ett märke som väntar på granskning gäller den inte än.
      logga: Boolean(d.logga) && (r.finns || !r.annat),
      ...(d.marke && r.finns ? (r.vektor ? { marke: d.marke } : { bild: d.marke }) : {}),
      ...(r.at ? { godkandAt: new Date(r.at).toISOString() } : {}),
      ...(d.vid ? { vid: d.vid } : {}),
    });
  }
  return { profiler, avvisade };
}

function allt(): Promise<Laddat> {
  if (!delat.registerProfiler || Date.now() - delat.registerProfiler.at > TTL) {
    const p = ladda().then(
      (nya) => (delat.registerSenast = nya),
      (e) => {
        console.error("register/profil", e instanceof Error ? e.message : e);
        delat.registerProfiler = null;
        // Hellre de senast lästa uppgifterna än inga: annars trycks en rättad klubb med sitt gamla namn.
        return delat.registerSenast ?? { profiler: new Map<string, Profil>(), avvisade: new Set<string>() };
      },
    );
    delat.registerProfiler = { at: Date.now(), allt: p };
  }
  return delat.registerProfiler.allt;
}

/** De godkända profilerna. Utan databas en tom karta: flödet fungerar då som innan registret fanns. */
export const godkandaProfiler = async (): Promise<Map<string, Profil>> => (await allt()).profiler;

/** Klubbarna som avvisats i registret: de går inte att välja, förhandsvisa eller publicera för. */
export const avvisade = async (): Promise<Set<string>> => (await allt()).avvisade;

/**
 * Klubbarna som väntar på granskning och därför inte går att välja i flödet än: de som lagts till eller importerats men
 * inte godkänts, och registrets klubbar som fått ett märke uppladdat. Frågas bara av klubbvalet.
 */
export async function vantande(): Promise<Vantande[]> {
  const rader = await query<{ club_id: string; source: string; kind: Typ; name: string | null; nickname: string | null; country: string; sport: string | null; city: string | null; colors: string[] | null; mark_hash: string | null; logga: boolean; vektor: boolean }>(
    `SELECT r.club_id, r.source, r.kind, r.name, r.nickname, r.country, r.sport, r.city, r.colors, r.mark_hash, (r.logo IS NOT NULL) AS logga, (m.svg IS NOT NULL) AS vektor
     FROM club_registry r LEFT JOIN club_marks m ON m.club_id = r.club_id AND m.hash = r.mark_hash
     WHERE r.status IN ('ny', 'andrad') AND (r.mark_hash IS NOT NULL OR (r.source <> 'register' AND r.approved IS NULL))`,
  );
  return rader.map((r) => ({ id: r.club_id, typ: r.kind, land: r.country, farger: r.colors ?? [], egen: r.source !== "register", logga: r.logga, vektor: r.vektor, ...(r.name ? { namn: r.name } : {}), ...(r.nickname ? { smeknamn: r.nickname } : {}), ...(r.sport ? { sport: r.sport } : {}), ...(r.city ? { ort: r.city } : {}), ...(r.mark_hash ? { marke: r.mark_hash } : {}) }));
}

/** Glömmer profilerna, så att nästa fråga läser om dem (efter ett godkännande, och i proven). */
export const glomProfiler = () => {
  delat.registerProfiler = null;
};

/** Är märket uppladdat och godkänt i klubbregistret? Då är det en vektor, och den går före registrets bild. */
export const arEgetMarke = (logo: string) => /^\/api\/v1\/register\/[^?]+\/logga\?v=/.test(logo);

/** Klubbens godkända märke ur registret, eller tomt: vektorn, bilden, eller en bild från tiden innan märkena sparades för sig. */
export const profilensLogga = (p: Pick<Profil, "id" | "marke" | "bild" | "logga">) => (p.marke || p.bild || p.logga ? loggaAdress(p.id, p.marke ?? p.bild) : "");

/** Märkets adress. Med `marke` är det just det märket (./marke.ts), och adressen kan sparas för alltid. */
export const loggaAdress = (id: string, marke?: string) => `/api/v1/register/${id}/logga${marke ? `?v=${marke}` : ""}`;
