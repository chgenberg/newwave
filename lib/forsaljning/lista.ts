import { query } from "@/lib/poc/db";
import type { Resultat } from "./inlasning";
import { artikelforslag, artikelregister, type Forslag, klubbforslag, klubbkandidater } from "./para";
import type { Radfel } from "./tolka";

/** Det som sidan Inläst data visar: inläsningarna, det som inte gick att para ihop och det som rättats. */
export type Inlasning = { id: string; namn: string; system: boolean; av: string | null; createdAt: string; updatedAt: string; angradAt: string | null; resultat: Partial<Resultat>; fel: Radfel[] };

export async function inlasningar(bolag: string, limit = 50): Promise<Inlasning[]> {
  const rader = await query<{ id: string; namn: string; kalla_id: string | null; dag: string | null; skapad_av: string | null; av: string | null; created_at: Date; updated_at: Date; angrad_at: Date | null; resultat: Partial<Resultat>; fel: Radfel[] }>(
    `SELECT i.id, i.namn, i.kalla_id, i.dag::text, i.created_at, i.updated_at, i.angrad_at, i.resultat, i.fel, coalesce(NULLIF(u.name, ''), u.email) AS av
     FROM salj_inlasningar i LEFT JOIN users u ON u.id = i.skapad_av WHERE i.company_id = $1 ORDER BY i.created_at DESC LIMIT ${Math.floor(limit)}`,
    [bolag],
  );
  return rader.map((r) => ({ id: r.id, namn: r.namn, system: r.dag !== null, av: r.av, createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString(), angradAt: r.angrad_at ? new Date(r.angrad_at).toISOString() : null, resultat: r.resultat ?? {}, fel: r.fel ?? [] }));
}

export type Ohopparat = { typ: "klubb" | "artikel"; nyckel: string; text: string; under: string; rader: number; antal: number; belopp: number; forslag: Forslag[] };

/** Klubbnamnen och artiklarna som inte gick att para ihop, de med mest sålt först, med förslag. */
export async function ohopparat(bolag: string, limit = 100): Promise<{ rader: Ohopparat[]; klubbar: number; artiklar: number }> {
  const fraga = (typ: "klubb" | "artikel", kol: string, text: string, under: string) =>
    query<{ nyckel: string; text: string; under: string | null; rader: number; antal: number; belopp: number | null; totalt: number }>(
      `SELECT s.${kol} AS nyckel, min(s.${text}) AS text, ${under} AS under, count(*)::int AS rader, sum(s.antal)::int AS antal, sum(s.belopp)::float8 AS belopp, (count(*) OVER ())::int AS totalt
       FROM salj_rader s WHERE s.company_id = $1 AND s.aktiv AND NOT s.avbruten AND NOT s.hoppad AND s.${typ === "klubb" ? "club_id" : "sku"} IS NULL
         AND NOT EXISTS (SELECT 1 FROM salj_par p WHERE p.company_id = s.company_id AND p.typ = '${typ}' AND p.nyckel = s.${kol})
       GROUP BY 1 ORDER BY sum(abs(coalesce(s.belopp, 0))) DESC, count(*) DESC, 1 LIMIT ${Math.floor(limit)}`,
      [bolag],
    );
  const [k, a] = await Promise.all([fraga("klubb", "klubb_nyckel", "klubb_text", "NULL"), fraga("artikel", "artikel_nyckel", "artikel_text", "min(s.titel)")]);
  const [kandidater, register] = await Promise.all([k.length ? klubbkandidater(bolag) : [], a.length ? artikelregister(bolag) : null]);
  const rad = (typ: "klubb" | "artikel", r: (typeof k)[number], forslag: Forslag[]): Ohopparat => ({ typ, nyckel: r.nyckel, text: r.text, under: r.under && r.under !== r.text ? r.under : "", rader: r.rader, antal: r.antal, belopp: r.belopp ?? 0, forslag });
  return {
    klubbar: k[0]?.totalt ?? 0,
    artiklar: a[0]?.totalt ?? 0,
    rader: [...k.map((r) => rad("klubb", r, klubbforslag(kandidater, r.text))), ...a.map((r) => rad("artikel", r, artikelforslag(register!, r.text, r.under ?? "")))],
  };
}

export type Rattat = { typ: "klubb" | "artikel"; nyckel: string; text: string; val: "par" | "egen" | "hoppa"; mal: string | null };

export const rattade = (bolag: string): Promise<Rattat[]> =>
  query<Rattat>(
    `SELECT p.typ, p.nyckel, p.text, p.val, CASE WHEN p.typ = 'klubb' THEN coalesce((SELECT coalesce(r.name, r.reg_name) FROM club_registry r WHERE r.club_id = p.mal), p.mal) ELSE p.mal END AS mal
     FROM salj_par p WHERE p.company_id = $1 ORDER BY p.updated_at DESC LIMIT 1000`,
    [bolag],
  );
