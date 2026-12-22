import { createHash } from "node:crypto";
import { aiNamn } from "@/lib/ai/funktioner";
import { type AiUtfall, UTFALL_NAMN } from "@/lib/ai/logg";
import { HANDELSER } from "@/lib/handelser/logg";
import { KONTO_HANDELSER } from "@/lib/konto/handelser";
import { bolagetsWordmarks } from "@/lib/newwave/wordmark/store";
import { granskningarFinns } from "@/lib/nwg/granska";
import { utkastFraga } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";

/**
 * Bolagets historik i ett flöde, för sidan Historik, revisionsunderlaget (lib/historik/export.ts) och historik-API:et
 * (app/api/v1/historik): händelserna (designerna och kontona) och AI-användningen.
 *
 * Raderna ligger i tidsordning och bläddras med en markör – tiden med mikrosekunder och radens id – så att ingen rad
 * hoppas över eller kommer två gånger, hur många de än är.
 *
 * AI-loggen (`ai_anvandning`) finns sedan december 2026. Det AI gjorde före den går att läsa ur det som redan är
 * sparat: modellanropens lista, läsningarna i händelseloggen, bildgranskarens besked och wordmarkens uppgift om hur de
 * kom till. De raderna visas som `harledd`. Ingenting skrivs om.
 */

export type HistorikRad = { id: string; at: string; markor: string; typ: "design" | "konto"; handelse: string; text: string; vemId: string | null; vem: string; design: string | null; klubb: string | null; produkt: string | null; galler: string | null; ai: { funktion: string; modell: string } | null; detalj: Record<string, unknown> };
export type AiRad = {
  id: string;
  at: string;
  markor: string;
  funktion: string;
  namn: string;
  modell: string;
  utfall: AiUtfall;
  utfallText: string;
  antal: number;
  vemId: string | null;
  vem: string;
  design: string | null;
  klubb: string | null;
  produkt: string | null;
  wordmark: string | null;
  godkandAv: string | null;
  godkandAt: string | null;
  /** Uppgiften är hämtad ur det som sparats före AI-loggen. */
  harledd: boolean;
  detalj: Record<string, unknown>;
};

/** Perioden: från och med `fran`, till (men inte med) `till`. */
export type Period = { fran?: Date | null; till?: Date | null };
export type Sidval = Period & { /** Markören från förra sidan. */ efter?: string | null; max?: number; /** Äldst först (API:et, revisionen) eller nyast först (sidan). */ ordning?: "aldst" | "nyast" };

// ── Markören ────────────────────────────────────────────────────────────────

const MARKOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)\|([a-z][a-zA-Z0-9_-]{1,80})$/;
const gorMarkor = (tid: unknown, id: unknown) => Buffer.from(`${tid}|${id}`).toString("base64url");
export function lasMarkor(v: string | null | undefined): { tid: string; id: string } | null {
  if (!v) return null;
  const m = MARKOR.exec(Buffer.from(v, "base64url").toString("utf8"));
  return m ? { tid: m[1], id: m[2] } : null;
}

// ── Frågorna ────────────────────────────────────────────────────────────────

/** $1 bolaget, $2 från, $3 till. */
const I_PERIODEN = (kol: string) => `($2::timestamptz IS NULL OR ${kol} >= $2) AND ($3::timestamptz IS NULL OR ${kol} < $3)`;
const GEMENSAM = "'Craft (gemensam inloggning)'";

const HANDELSER_SQL = `
  SELECT 'd' || e.id AS id, e.at, 'design' AS typ, e.handelse, e.vem_id, e.vem, e.design_id, e.club_id, e.club_product_id, NULL::text AS mal, e.ai, e.detalj
    FROM design_events e WHERE e.company_id = $1 AND ${I_PERIODEN("e.at")}
  UNION ALL
  SELECT 'k' || a.id, a.at, 'konto', a.action, a.user_id,
         coalesce(nullif(u.name, ''), u.email, CASE WHEN a.company_id = 'craft' AND (a.user_id IS NULL OR a.user_id = 'craft') THEN ${GEMENSAM} END, a.user_id),
         NULL, NULL, NULL, coalesce(nullif(m.name, ''), m.email, a.target), NULL::jsonb, a.detail
    FROM audit_events a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN users m ON m.id = a.target
   WHERE a.company_id = $1 AND ${I_PERIODEN("a.at")}`;

/** Läsningen i händelseloggen (e) är den som wordmarket (w) kom ur: den skrevs strax efter att modellen svarat. */
const SAMMA_LASNING = "e.at BETWEEN w.at::timestamptz - interval '5 seconds' AND w.at::timestamptz + interval '30 seconds'";

/**
 * $4: bolagets wordmarks som AI läst eller föreslagit, `[{id, namn, at, uppgift, modell}]`. Ett förslag ger flera mallar
 * och en fil kan sparas flera gånger: `tillfalle` är tiden som står i dem alla, och den som knyter en design till raden.
 */
const AI_SQL = `
  WITH w AS (SELECT * FROM jsonb_to_recordset($4::jsonb) AS x(id text, namn text, at text, uppgift text, modell text))
  SELECT 'a' || a.id AS id, a.at, a.funktion, a.modell, a.utfall, a.antal, a.vem_id, a.vem, a.design_id, a.club_id, a.club_product_id,
         (SELECT w.id FROM w WHERE a.ref IS NOT NULL AND w.at = a.ref LIMIT 1) AS wordmark, a.ref AS tillfalle, a.detalj, a.godkand_namn, a.godkand_at, false AS harledd
    FROM ai_anvandning a WHERE a.company_id = $1 AND ${I_PERIODEN("a.at")}
  UNION ALL
  SELECT 'm' || m.id, m.at, CASE m.what WHEN 'text' THEN 'texter' ELSE 'bilder' END, m.model, CASE WHEN m.ok THEN 'klart' ELSE 'fel' END, 1,
         e.vem_id, e.vem, d.id, coalesce(c.club_id, u.club_id), c.id, NULL, NULL, '{}'::jsonb, coalesce(nullif(p.name, ''), p.email, g.approved_by), g.approved_at, true
    FROM poc_model_calls m
    LEFT JOIN club_products c ON m.what = 'miljobild' AND c.id = m.ref
    LEFT JOIN poc_content_drafts u ON m.what = 'text' AND u.id = m.ref
    LEFT JOIN designs d ON d.id = coalesce(c.design_id, u.design_id)
    LEFT JOIN LATERAL (SELECT x.vem_id, x.vem, x.ai->>'funktion' AS slag FROM design_events x
                        WHERE m.what = 'miljobild' AND m.ok AND x.handelse = 'ai_bild' AND x.club_product_id = m.ref AND x.at BETWEEN m.at AND m.at + interval '10 seconds' ORDER BY x.at LIMIT 1) e ON true
    LEFT JOIN LATERAL (SELECT y.approved_by, y.approved_at FROM poc_material_godkant y
                        WHERE m.ok AND y.approved_at >= m.at AND ((m.what = 'text' AND y.draft_id = m.ref AND y.format = 'texter')
                           OR (m.what = 'miljobild' AND y.format = CASE WHEN e.slag = 'AI-bild i miljö' THEN 'aibild:miljo:' WHEN e.slag IS NOT NULL THEN 'aibild:plagg:' END || m.ref)) LIMIT 1) g ON true
    LEFT JOIN users p ON p.id = g.approved_by
   WHERE NOT m.i_ai_loggen AND coalesce(d.company_id, 'craft') = $1 AND ${I_PERIODEN("m.at")}
  UNION ALL
  SELECT 'l' || e.id, e.at, 'lasning', coalesce(e.ai->>'modell', ''), 'klart', 1, e.vem_id, e.vem, NULL, NULL, NULL, x.id, x.at, '{}'::jsonb, NULL, NULL, true
    FROM design_events e LEFT JOIN LATERAL (SELECT w.id, w.at FROM w WHERE w.uppgift = 'read' AND ${SAMMA_LASNING} ORDER BY w.at DESC, w.id LIMIT 1) x ON true
   WHERE e.handelse = 'ai_lasning' AND NOT (e.detalj ? 'aiLogg') AND coalesce(e.company_id, 'craft') = $1 AND ${I_PERIODEN("e.at")}
  UNION ALL
  SELECT 'g' || md5(n.nyckel), n.created_at, 'granskning', n.modell, 'klart', 1, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
         jsonb_build_object('plagg', n.nr, 'farg', n.fargkod, 'yta', n.zon, 'godkand', n.godkand), NULL, NULL, true
    FROM nwg_granskningar n WHERE $1 = 'craft' AND NOT n.i_ai_loggen AND ${I_PERIODEN("n.created_at")}
  UNION ALL
  SELECT 'w' || w.id, w.at::timestamptz, CASE w.uppgift WHEN 'read' THEN 'lasning' ELSE 'wordmark' END, w.modell, 'klart', 1, NULL, NULL,
         (SELECT d.id FROM designs d WHERE d.company_id = $1 AND d.source->>'template' IN (SELECT y.id FROM w y WHERE y.at = w.at) ORDER BY d.created_at LIMIT 1), NULL, NULL, w.id, w.at, jsonb_build_object('namn', w.namn), NULL, NULL, true
    FROM (SELECT DISTINCT ON (at, uppgift) * FROM w ORDER BY at, uppgift, id) w
   WHERE NOT EXISTS (SELECT 1 FROM ai_anvandning a WHERE a.ref = w.at AND (a.utfall <> 'sparat' OR w.at::timestamptz >= (SELECT min(b.at) FROM ai_anvandning b)))
     AND NOT (w.uppgift = 'read' AND EXISTS (SELECT 1 FROM design_events e WHERE e.handelse = 'ai_lasning' AND ${SAMMA_LASNING}))
     AND ${I_PERIODEN("w.at::timestamptz")}`;

type Slag = "handelser" | "ai";
const SQL: Record<Slag, string> = { handelser: HANDELSER_SQL, ai: AI_SQL };
const TID = `to_char(r.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

type Rad = Record<string, unknown>;
const txt = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

const tillHandelse = (r: Rad): HistorikRad => ({
  id: String(r.id),
  at: new Date(r.at as Date).toISOString(),
  markor: gorMarkor(r.tid, r.id),
  typ: r.typ as HistorikRad["typ"],
  handelse: String(r.handelse),
  text: (r.typ === "design" ? HANDELSER[r.handelse as keyof typeof HANDELSER] : KONTO_HANDELSER[String(r.handelse)]) ?? String(r.handelse),
  vemId: txt(r.vem_id),
  vem: txt(r.vem) ?? "Okänd",
  design: txt(r.design_id),
  klubb: txt(r.club_id),
  produkt: txt(r.club_product_id),
  galler: txt(r.mal),
  ai: (r.ai as HistorikRad["ai"]) ?? null,
  detalj: obj(r.detalj),
});

const tillAi = (r: Rad): AiRad => ({
  id: String(r.id),
  at: new Date(r.at as Date).toISOString(),
  markor: gorMarkor(r.tid, r.id),
  funktion: String(r.funktion),
  namn: aiNamn(String(r.funktion)),
  modell: String(r.modell),
  utfall: r.utfall as AiUtfall,
  utfallText: UTFALL_NAMN[r.utfall as AiUtfall] ?? String(r.utfall),
  antal: Number(r.antal),
  vemId: txt(r.vem_id),
  vem: txt(r.vem) ?? (r.harledd ? "Okänd" : "Next Wave"),
  design: txt(r.design_id),
  klubb: txt(r.club_id),
  produkt: txt(r.club_product_id),
  wordmark: txt(r.wordmark),
  godkandAv: txt(r.godkand_namn),
  godkandAt: r.godkand_at ? new Date(r.godkand_at as Date).toISOString() : null,
  harledd: Boolean(r.harledd),
  detalj: obj(r.detalj),
});

/** Bolagets wordmarks som AI läst eller föreslagit, för frågan ovan. */
async function aiWordmarks(bolag: string): Promise<{ id: string; namn: string; at: string; uppgift: string; modell: string }[]> {
  const alla = await bolagetsWordmarks(bolag).catch(() => []);
  return alla.flatMap((t) => (t.made?.ai && !Number.isNaN(Date.parse(t.made.ai.at)) ? [{ id: t.id, namn: t.name, at: t.made.ai.at, uppgift: t.made.ai.task, modell: t.made.ai.model }] : []));
}

/** Frågan och dess värden. Tabellerna som ägs av andra delar skapas av dem; här ser vi till att de finns. */
async function fragan(slag: Slag, bolag: string, p: Period, wordmarks?: Awaited<ReturnType<typeof aiWordmarks>>): Promise<{ sql: string; varden: unknown[] }> {
  const varden: unknown[] = [bolag, p.fran ?? null, p.till ?? null];
  if (slag === "ai") {
    await Promise.all([granskningarFinns(), utkastFraga("SELECT 1")]);
    varden.push(JSON.stringify(wordmarks ?? (await aiWordmarks(bolag))));
  }
  return { sql: `SELECT r.*, ${TID} AS tid FROM (${SQL[slag]}) r`, varden };
}

async function sida(slag: Slag, bolag: string, v: Sidval): Promise<{ rader: Rad[]; fler: boolean }> {
  const { sql, varden } = await fragan(slag, bolag, v);
  const max = Math.min(1000, Math.max(1, Math.floor(v.max ?? 100)));
  const m = lasMarkor(v.efter);
  const nyast = v.ordning === "nyast";
  const n = varden.length;
  const rader = await query(
    `${sql} ${m ? `WHERE (r.at, r.id) ${nyast ? "<" : ">"} ($${n + 2}::timestamptz, $${n + 3})` : ""} ORDER BY r.at ${nyast ? "DESC" : "ASC"}, r.id ${nyast ? "DESC" : "ASC"} LIMIT $${n + 1}`,
    [...varden, max + 1, ...(m ? [m.tid, m.id] : [])],
  );
  return { rader: rader.slice(0, max), fler: rader.length > max };
}

/** En sida av bolagets händelser. */
export async function historik(bolag: string, v: Sidval = {}): Promise<{ rader: HistorikRad[]; fler: boolean }> {
  const s = await sida("handelser", bolag, v);
  return { rader: s.rader.map(tillHandelse), fler: s.fler };
}

/** En sida av bolagets AI-användning. */
export async function aiAnvandning(bolag: string, v: Sidval = {}): Promise<{ rader: AiRad[]; fler: boolean }> {
  const s = await sida("ai", bolag, v);
  return { rader: s.rader.map(tillAi), fler: s.fler };
}

/**
 * AI-raderna som hör till designen: dess egna och versionernas, produkternas, tillfällena då AI läste eller föreslog
 * wordmarken de är gjorda med, skisserna av samma referensbild och bildgranskarens besked om produkternas ytor
 * (`granskningar`: nycklarna). Nyast först.
 */
export async function aiForDesign(bolag: string, d: { ids: string[]; wordmarks: string[]; granskningar: string[] }, max = 500): Promise<AiRad[]> {
  const alla = await aiWordmarks(bolag);
  const tillfallen = [...new Set(alla.filter((w) => d.wordmarks.includes(w.id)).map((w) => w.at))];
  const { sql, varden } = await fragan("ai", bolag, {}, alla);
  const rader = await query(
    `WITH alla AS (${sql}),
      mina AS (SELECT a.* FROM alla a WHERE a.design_id = ANY($5) OR a.club_product_id IN (SELECT id FROM club_products WHERE design_id = ANY($5))
                 OR a.tillfalle = ANY($6) OR (a.harledd AND a.funktion = 'granskning' AND a.id = ANY($7)))
     SELECT * FROM mina
     UNION
     SELECT a.* FROM alla a WHERE a.funktion = 'wordmark' AND a.detalj ? 'underlag'
        AND EXISTS (SELECT 1 FROM mina m WHERE m.tillfalle = ANY($6) AND m.detalj ? 'underlag' AND (a.detalj->'underlag') <@ (m.detalj->'underlag'))
     ORDER BY at DESC, id DESC LIMIT $8`,
    [...varden, d.ids, tillfallen, d.granskningar.map((n) => `g${createHash("md5").update(n).digest("hex")}`), max],
  );
  return rader.map(tillAi);
}

/** Hur många gånger varje funktion använts i perioden. */
export async function aiSumma(bolag: string, p: Period = {}): Promise<Record<string, number>> {
  const { sql, varden } = await fragan("ai", bolag, p);
  const rader = await query<{ funktion: string; n: number }>(`SELECT x.funktion, sum(x.antal)::int AS n FROM (${sql}) x WHERE x.utfall <> 'fel' GROUP BY x.funktion`, varden);
  return Object.fromEntries(rader.map((r) => [r.funktion, r.n]));
}

const OMGANG = 5000;

/**
 * Alla rader i perioden, äldst först, utan tak: hämtas i omgångar med markören, så att varken minnet eller databasens
 * anslutningar binds hur många raderna än är och hur långsamt någon än laddar ner. Perioden slutar senast nu, så att
 * det som händer medan filen görs hamnar i nästa.
 */
async function* alla(slag: Slag, bolag: string, p: Period, bara?: readonly string[]): AsyncGenerator<Rad[]> {
  const nu = new Date();
  const { sql, varden } = await fragan(slag, bolag, { fran: p.fran, till: p.till && p.till < nu ? p.till : nu });
  const n = varden.length;
  const kolumn = slag === "handelser" ? "r.handelse" : "r.funktion";
  let sist: Rad | undefined;
  for (;;) {
    const rader: Rad[] = await query(
      `${sql} WHERE ($${n + 1}::text[] IS NULL OR ${kolumn} = ANY($${n + 1})) AND ($${n + 2}::timestamptz IS NULL OR (r.at, r.id) > ($${n + 2}::timestamptz, $${n + 3}::text)) ORDER BY r.at, r.id LIMIT ${OMGANG}`,
      [...varden, bara ?? null, sist?.tid ?? null, sist?.id ?? null],
    );
    if (rader.length) yield rader;
    if (rader.length < OMGANG) return;
    sist = rader.at(-1);
  }
}

export async function* allaHandelser(bolag: string, p: Period = {}, bara?: readonly string[]): AsyncGenerator<HistorikRad[]> {
  for await (const r of alla("handelser", bolag, p, bara)) yield r.map(tillHandelse);
}
export async function* allAiAnvandning(bolag: string, p: Period = {}): AsyncGenerator<AiRad[]> {
  for await (const r of alla("ai", bolag, p)) yield r.map(tillAi);
}
