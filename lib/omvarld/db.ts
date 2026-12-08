import { query, tx } from "@/lib/poc/db";

/**
 * Omvärldsbevakningens tabeller. Ett sökord är det Craft vill följa (t.ex. "Craft"), med en avgränsning som säger vad
 * som menas och domäner som inte räknas (sökordets egna webbplatser). En körning söker av webben för alla sökord – en
 * gång i veckan, eller direkt för ett nytt sökord – och varje träff är en sida som nämner sökordet, med källa,
 * publiceringsdatum, utdrag och en kort analys. Tabellerna skapas av koden, som plattformens övriga.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS omv_sokord (
  id bigserial PRIMARY KEY,
  sokord text NOT NULL,
  avgransning text NOT NULL DEFAULT '',
  utesluts text[] NOT NULL DEFAULT '{}',
  skapad timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS omv_sokord_unik ON omv_sokord (lower(sokord));
CREATE TABLE IF NOT EXISTS omv_korningar (
  id bigserial PRIMARY KEY,
  typ text NOT NULL,
  nyckel text NOT NULL UNIQUE,
  sokord bigint REFERENCES omv_sokord(id) ON DELETE CASCADE,
  fran date NOT NULL,
  start timestamptz NOT NULL DEFAULT now(),
  slut timestamptz,
  status text NOT NULL DEFAULT 'pagar',
  forsok int NOT NULL DEFAULT 1,
  fel text,
  statistik jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS omv_traffar (
  id bigserial PRIMARY KEY,
  sokord bigint NOT NULL REFERENCES omv_sokord(id) ON DELETE CASCADE,
  korning bigint REFERENCES omv_korningar(id) ON DELETE SET NULL,
  url text NOT NULL,
  nyckel text NOT NULL,
  rubrik text NOT NULL,
  kalla text NOT NULL,
  doman text NOT NULL,
  marknad text NOT NULL,
  publicerad date,
  hittad timestamptz NOT NULL DEFAULT now(),
  ord int,
  ingress text NOT NULL DEFAULT '',
  utdrag text NOT NULL DEFAULT '',
  sammanfattning text NOT NULL DEFAULT '',
  ton text NOT NULL DEFAULT 'neutral',
  amne text NOT NULL DEFAULT '',
  relevant boolean NOT NULL DEFAULT true,
  last boolean NOT NULL DEFAULT true,
  UNIQUE (sokord, nyckel)
);
CREATE INDEX IF NOT EXISTS omv_traffar_datum ON omv_traffar (sokord, publicerad DESC);
CREATE TABLE IF NOT EXISTS omv_analyser (
  korning bigint NOT NULL REFERENCES omv_korningar(id) ON DELETE CASCADE,
  sokord bigint NOT NULL REFERENCES omv_sokord(id) ON DELETE CASCADE,
  fran date NOT NULL,
  till date NOT NULL,
  text text NOT NULL,
  antal int NOT NULL,
  skapad timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (korning, sokord)
);
-- Craft är det första sökordet. Det läggs in bara när bevakningen är helt ny, så att ett borttaget sökord inte kommer
-- tillbaka av sig självt.
INSERT INTO omv_sokord (sokord, avgransning, utesluts)
SELECT 'Craft', 'Sportklädesmärket Craft Sportswear (ägs av New Wave Group) – inte hantverk, öl eller spel', ARRAY['craftsportswear.com', 'newwavegroup.com']
WHERE NOT EXISTS (SELECT 1 FROM omv_sokord) AND NOT EXISTS (SELECT 1 FROM omv_korningar);
`;

const g = globalThis as unknown as { omvSchema?: { sql: string; ready: Promise<void> } };
function ready(): Promise<void> {
  if (g.omvSchema?.sql !== SCHEMA) {
    const run = tx(async (db) => {
      await query("SELECT pg_advisory_xact_lock(4711061)", [], db);
      await query(SCHEMA, [], db);
    });
    g.omvSchema = { sql: SCHEMA, ready: run };
    run.catch(() => {
      if (g.omvSchema?.ready === run) g.omvSchema = undefined;
    });
  }
  return g.omvSchema!.ready;
}

// ── Sökord ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type Sokord = { id: number; sokord: string; avgransning: string; utesluts: string[]; skapad: string };

const sokordRad = (r: { id: string; sokord: string; avgransning: string; utesluts: string[]; skapad: Date }): Sokord => ({ id: Number(r.id), sokord: r.sokord, avgransning: r.avgransning, utesluts: r.utesluts, skapad: r.skapad.toISOString() });

export async function allaSokord(): Promise<Sokord[]> {
  await ready();
  return (await query<{ id: string; sokord: string; avgransning: string; utesluts: string[]; skapad: Date }>("SELECT id, sokord, avgransning, utesluts, skapad FROM omv_sokord ORDER BY skapad, id")).map(sokordRad);
}

/** Ett nytt sökord. Finns det redan (oavsett versaler) returneras det befintliga och `nytt` är falskt. */
export async function laggTillSokord(sokord: string, avgransning: string): Promise<{ sokord: Sokord; nytt: boolean }> {
  await ready();
  const ny = await query<{ id: string; sokord: string; avgransning: string; utesluts: string[]; skapad: Date }>(
    "INSERT INTO omv_sokord (sokord, avgransning) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id, sokord, avgransning, utesluts, skapad",
    [sokord, avgransning],
  );
  if (ny[0]) return { sokord: sokordRad(ny[0]), nytt: true };
  const fanns = await query<{ id: string; sokord: string; avgransning: string; utesluts: string[]; skapad: Date }>("SELECT id, sokord, avgransning, utesluts, skapad FROM omv_sokord WHERE lower(sokord) = lower($1)", [sokord]);
  return { sokord: sokordRad(fanns[0]), nytt: false };
}

/** Tar bort sökordet med dess träffar och analyser. */
export async function taBortSokord(id: number): Promise<boolean> {
  await ready();
  return (await query("DELETE FROM omv_sokord WHERE id = $1 RETURNING id", [id])).length > 0;
}

// ── Körningar ────────────────────────────────────────────────────────────────────────────────────────────────────

/** En körning som hängt sig (t.ex. för att servern startades om under den) räknas som avbruten efter så här lång tid. */
const HANGD = "3 hours";
const MAX_FORSOK = 3;

/**
 * Tar en körning med nyckeln, om ingen annan har den: en ny rad, eller en tidigare som misslyckades eller hängde sig
 * (högst tre försök). Returnerar körningens id, eller null om den redan är tagen eller klar.
 */
export async function taKorning(typ: "vecka" | "nytt", nyckel: string, fran: string, sokord: number | null = null): Promise<number | null> {
  await ready();
  const ny = await query<{ id: string }>("INSERT INTO omv_korningar (typ, nyckel, fran, sokord) VALUES ($1, $2, $3, $4) ON CONFLICT (nyckel) DO NOTHING RETURNING id", [typ, nyckel, fran, sokord]);
  if (ny[0]) return Number(ny[0].id);
  const igen = await query<{ id: string }>(
    `UPDATE omv_korningar SET status = 'pagar', start = now(), slut = NULL, fel = NULL, forsok = forsok + 1
     WHERE nyckel = $1 AND forsok < ${MAX_FORSOK} AND (status = 'fel' OR (status = 'pagar' AND start < now() - interval '${HANGD}'))
     RETURNING id`,
    [nyckel],
  );
  return igen[0] ? Number(igen[0].id) : null;
}

export async function avslutaKorning(id: number, status: "klar" | "fel", statistik: Record<string, unknown>, fel?: string): Promise<void> {
  await ready();
  await query("UPDATE omv_korningar SET status = $2, slut = now(), statistik = $3, fel = $4 WHERE id = $1", [id, status, JSON.stringify(statistik), fel ?? null]);
}

/** Har någon veckokörning gjorts (eller påbörjats)? Den första görs direkt, de följande måndag natt. */
export async function senasteVeckokorning(): Promise<{ nyckel: string; start: string; status: string } | null> {
  await ready();
  const r = await query<{ nyckel: string; start: Date; status: string }>("SELECT nyckel, start, status FROM omv_korningar WHERE typ = 'vecka' ORDER BY start DESC LIMIT 1");
  return r[0] ? { nyckel: r[0].nyckel, start: r[0].start.toISOString(), status: r[0].status } : null;
}

/** Datumet den senast lyckade veckokörningen sökte från och när den startade – nästa söker från dess start. */
export async function senastKlaraVeckokorning(): Promise<{ start: string } | null> {
  await ready();
  const r = await query<{ start: Date }>("SELECT start FROM omv_korningar WHERE typ = 'vecka' AND status = 'klar' ORDER BY start DESC LIMIT 1");
  return r[0] ? { start: r[0].start.toISOString() } : null;
}

// ── Träffar ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type NyTraff = {
  sokord: number;
  korning: number;
  url: string;
  nyckel: string;
  rubrik: string;
  kalla: string;
  doman: string;
  marknad: string;
  publicerad: string | null;
  ord: number | null;
  ingress: string;
  utdrag: string;
  sammanfattning: string;
  ton: string;
  amne: string;
  relevant: boolean;
  last: boolean;
};

/** Adresserna som redan finns för sökordet – de söks inte av igen. */
export async function kandaNycklar(sokord: number): Promise<Set<string>> {
  await ready();
  return new Set((await query<{ nyckel: string }>("SELECT nyckel FROM omv_traffar WHERE sokord = $1", [sokord])).map((r) => r.nyckel));
}

export async function sparaTraffar(traffar: NyTraff[]): Promise<number> {
  if (!traffar.length) return 0;
  await ready();
  const r = await query<{ id: string }>(
    `INSERT INTO omv_traffar (sokord, korning, url, nyckel, rubrik, kalla, doman, marknad, publicerad, ord, ingress, utdrag, sammanfattning, ton, amne, relevant, last)
     SELECT sokord, korning, url, nyckel, rubrik, kalla, doman, marknad, publicerad, ord, ingress, utdrag, sammanfattning, ton, amne, relevant, last
     FROM json_populate_recordset(null::omv_traffar, $1::json)
     ON CONFLICT (sokord, nyckel) DO NOTHING RETURNING id`,
    [JSON.stringify(traffar)],
  );
  return r.length;
}

export async function sparaAnalys(a: { korning: number; sokord: number; fran: string; till: string; text: string; antal: number }): Promise<void> {
  await ready();
  await query(
    "INSERT INTO omv_analyser (korning, sokord, fran, till, text, antal) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (korning, sokord) DO UPDATE SET text = $5, antal = $6, fran = $3, till = $4, skapad = now()",
    [a.korning, a.sokord, a.fran, a.till, a.text, a.antal],
  );
}

// ── Sidan ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type Traff = {
  id: number;
  sokord: number;
  url: string;
  rubrik: string;
  kalla: string;
  doman: string;
  marknad: string;
  /** Publiceringsdatumet, eller dagen träffen hittades om sidan inte visar något. */
  datum: string;
  datumOsakert: boolean;
  ord: number | null;
  ingress: string;
  utdrag: string;
  sammanfattning: string;
  ton: "positiv" | "neutral" | "negativ";
  amne: string;
};

export type Analys = { sokord: number; fran: string; till: string; text: string; antal: number; skapad: string };

const dag = (d: Date | null) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : null);

/** Allt sidan visar: sökorden, de relevanta träffarna (nyast först), den senaste analysen per sökord och läget. */
export async function omvarldsData(): Promise<{ sokord: Sokord[]; traffar: Traff[]; analyser: Analys[]; pagar: boolean; senast: string | null }> {
  await ready();
  const [sokord, traffar, analyser, korningar] = await Promise.all([
    allaSokord(),
    query<{ id: string; sokord: string; url: string; rubrik: string; kalla: string; doman: string; marknad: string; publicerad: Date | null; hittad: Date; ord: number | null; ingress: string; utdrag: string; sammanfattning: string; ton: string; amne: string }>(
      `SELECT id, sokord, url, rubrik, kalla, doman, marknad, publicerad, hittad, ord, ingress, utdrag, sammanfattning, ton, amne
       FROM omv_traffar WHERE relevant ORDER BY coalesce(publicerad, hittad::date) DESC, hittad DESC LIMIT 2000`,
    ),
    query<{ sokord: string; fran: Date; till: Date; text: string; antal: number; skapad: Date }>(
      `SELECT DISTINCT ON (a.sokord) a.sokord, a.fran, a.till, a.text, a.antal, a.skapad
       FROM omv_analyser a ORDER BY a.sokord, a.skapad DESC`,
    ),
    query<{ status: string; start: Date; slut: Date | null }>(
      `SELECT status, start, slut FROM omv_korningar WHERE status = 'klar' OR (status = 'pagar' AND start > now() - interval '${HANGD}') ORDER BY start DESC LIMIT 20`,
    ),
  ]);
  const klar = korningar.find((k) => k.status === "klar");
  return {
    sokord,
    traffar: traffar.map((t) => ({
      id: Number(t.id),
      sokord: Number(t.sokord),
      url: t.url,
      rubrik: t.rubrik,
      kalla: t.kalla,
      doman: t.doman,
      marknad: t.marknad,
      datum: dag(t.publicerad) ?? dag(t.hittad)!,
      datumOsakert: !t.publicerad,
      ord: t.ord,
      ingress: t.ingress,
      utdrag: t.utdrag,
      sammanfattning: t.sammanfattning,
      ton: (["positiv", "negativ"].includes(t.ton) ? t.ton : "neutral") as Traff["ton"],
      amne: t.amne,
    })),
    analyser: analyser.map((a) => ({ sokord: Number(a.sokord), fran: dag(a.fran)!, till: dag(a.till)!, text: a.text, antal: a.antal, skapad: a.skapad.toISOString() })),
    pagar: korningar.some((k) => k.status === "pagar"),
    senast: klar ? (klar.slut ?? klar.start).toISOString() : null,
  };
}
