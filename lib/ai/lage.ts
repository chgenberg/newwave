import { query } from "@/lib/poc/db";
import { type Sprak, texter } from "@/lib/sprak";

/**
 * AI-omkopplaren (New Waves riktlinjer för AI): stänger av alla anrop till AI-modellerna på hela plattformen. Allt som
 * använder AI frågar `hasOpenAIKey()` (lib/openai.ts) först; med AI avstängd svarar den nej, precis som utan nyckel,
 * och varje del går sin väg utan AI. Bilderna ur bildmallarna (lib/bildmallar) använder aldrig AI.
 *
 * Läget står i databasen (`ai_lage`) och hålls i minnet; det läses när servern startar (instrumentation.ts) och sedan
 * högst var femtonde sekund. `AI=av` i miljön stänger av AI oavsett vad som står i databasen.
 */

const TTL = 15_000;

/**
 * AI-funktionerna med en egen omkopplare (leverantörssvaret 5.1.3). Halsduksagenten och övriga verktyg följer den
 * gemensamma omkopplaren. Utan eget val gäller standarden: på, eller av med `AI_STANDARD=av` (New Waves miljö, där
 * varje funktion slås på först när New Wave godkänt den).
 */
export const AI_FUNKTIONER = {
  bilder: "AI-bilder av plaggen",
  granskning: "Bildgranskningen",
  lasning: "Designläsningen",
  texter: "Texterna till klubbarna",
  wordmark: "Wordmark-agenten och skisserna",
} as const;
export type AiFunktion = keyof typeof AI_FUNKTIONER;
export const isAiFunktion = (v: unknown): v is AiFunktion => typeof v === "string" && v in AI_FUNKTIONER;

/** Hur AI-bilder märks (leverantörssvaret 5.2.5): texten, ikonen och var märkningen står. Varje bolag kan ha sin egen (lib/ai/bolag.ts). */
export type Markning = { text: string; ikon: boolean; placering: "i" | "under" };
export const MARKNING_STANDARD: Markning = { text: "AI-genererad bild", ikon: true, placering: "i" };

type Lage = { av: boolean; funktioner: Partial<Record<AiFunktion, boolean>>; markning: Markning; at: number };
const g = globalThis as unknown as { nwAi?: Lage; nwAiLaddar?: Promise<void> };

export const aiAvIMiljon = () => process.env.AI === "av";
const standard = () => process.env.AI_STANDARD !== "av";

/**
 * Får AI användas just nu – alls, eller för funktionen `f`? Synkron: svarar med det senast lästa läget och läser om
 * det i bakgrunden när det är gammalt.
 */
export function aiPa(f?: AiFunktion): boolean {
  if (aiAvIMiljon()) return false;
  if (!g.nwAi || Date.now() - g.nwAi.at > TTL) void laddaAiLage().catch(() => {});
  if (g.nwAi?.av) return false;
  return f ? (g.nwAi?.funktioner[f] ?? standard()) : true;
}

/** Märkningens inställningar, som de senast lästes (standard innan de lästs). */
export const markning = (): Markning => g.nwAi?.markning ?? MARKNING_STANDARD;

/** Märkningen på klubbens språk: standardtexten översätts, en text som bolaget skrivit själv står kvar. */
export const paSpraket = (m: Markning, sprak: Sprak): Markning => (m.text === MARKNING_STANDARD.text ? { ...m, text: texter(sprak).aiMarkning } : m);

export const rensaMarkning = (m: unknown): Markning => {
  const x = (m ?? {}) as Partial<Markning>;
  return {
    text: typeof x.text === "string" && x.text.trim() ? x.text.trim().slice(0, 40) : MARKNING_STANDARD.text,
    ikon: typeof x.ikon === "boolean" ? x.ikon : MARKNING_STANDARD.ikon,
    placering: x.placering === "under" ? "under" : "i",
  };
};

/**
 * Hur många gånger någon märkning har ändrats sedan servern startade. Filmkön jämför med den: märkningen är inklippt i
 * filmen, så en ny märkning betyder nya filmer (lib/poc/fotoko.ts).
 */
const m = globalThis as unknown as { nwMarkningVersion?: number };
export const markningVersion = () => m.nwMarkningVersion ?? 0;
export const nyMarkning = () => {
  m.nwMarkningVersion = markningVersion() + 1;
};

/** Läser läget ur databasen. Går det inte att läsa behålls det förra. */
export async function laddaAiLage(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  g.nwAiLaddar ??= (async () => {
    try {
      const [r] = await query<{ av: boolean; funktioner: Lage["funktioner"]; markning: unknown }>("SELECT av, funktioner, markning FROM ai_lage WHERE id = 1");
      g.nwAi = { av: Boolean(r?.av), funktioner: r?.funktioner ?? {}, markning: rensaMarkning(r?.markning), at: Date.now() };
    } finally {
      g.nwAiLaddar = undefined;
    }
  })();
  return g.nwAiLaddar;
}

export type AiLage = { pa: boolean; iMiljon: boolean; funktioner: Record<AiFunktion, boolean>; standard: boolean; markning: Markning; andradAv?: string; andradAt?: string };

export async function aiLage(): Promise<AiLage> {
  const [r] = await query<{ av: boolean; funktioner: Lage["funktioner"]; markning: unknown; andrad_av: string | null; andrad_at: Date | null; namn: string | null }>(
    "SELECT a.av, a.funktioner, a.markning, a.andrad_av, a.andrad_at, coalesce(nullif(u.name, ''), u.email) AS namn FROM ai_lage a LEFT JOIN users u ON u.id = a.andrad_av WHERE a.id = 1",
  );
  g.nwAi = { av: Boolean(r?.av), funktioner: r?.funktioner ?? {}, markning: rensaMarkning(r?.markning), at: Date.now() };
  const funktioner = Object.fromEntries((Object.keys(AI_FUNKTIONER) as AiFunktion[]).map((f) => [f, r?.funktioner?.[f] ?? standard()])) as Record<AiFunktion, boolean>;
  return {
    pa: !aiAvIMiljon() && !r?.av,
    iMiljon: aiAvIMiljon(),
    funktioner,
    standard: standard(),
    markning: g.nwAi.markning,
    ...(r?.andrad_at ? { andradAv: r.namn ?? (r.andrad_av === "craft" ? "Craft" : (r.andrad_av ?? undefined)), andradAt: new Date(r.andrad_at).toISOString() } : {}),
  };
}

/** Slår på eller av AI för hela plattformen och skriver det i händelseloggen. */
export async function sattAiLage(pa: boolean, vem: { userId: string; companyId: string }): Promise<void> {
  await query(
    `INSERT INTO ai_lage (id, av, andrad_av, andrad_at) VALUES (1, $1, $2, now())
     ON CONFLICT (id) DO UPDATE SET av = EXCLUDED.av, andrad_av = EXCLUDED.andrad_av, andrad_at = EXCLUDED.andrad_at`,
    [!pa, vem.userId],
  );
  await query("INSERT INTO audit_events (user_id, company_id, action, target, detail) VALUES ($1, $2, $3, 'ai', '{}')", [vem.userId, vem.companyId, pa ? "ai_pa" : "ai_av"]);
  g.nwAi = undefined;
  await laddaAiLage();
}

/** Slår på eller av en AI-funktion och skriver det i händelseloggen. */
export async function sattAiFunktion(f: AiFunktion, pa: boolean, vem: { userId: string; companyId: string }): Promise<void> {
  await query(
    `INSERT INTO ai_lage (id, funktioner, andrad_av, andrad_at) VALUES (1, jsonb_build_object($1::text, $2::boolean), $3, now())
     ON CONFLICT (id) DO UPDATE SET funktioner = ai_lage.funktioner || jsonb_build_object($1::text, $2::boolean), andrad_av = EXCLUDED.andrad_av, andrad_at = EXCLUDED.andrad_at`,
    [f, pa, vem.userId],
  );
  await query("INSERT INTO audit_events (user_id, company_id, action, target, detail) VALUES ($1, $2, $3, 'ai', $4::jsonb)", [vem.userId, vem.companyId, pa ? "ai_pa" : "ai_av", JSON.stringify({ funktion: f })]);
  g.nwAi = undefined;
  await laddaAiLage();
}

/** Sparar märkningens inställningar. */
export async function sattMarkning(m: Partial<Markning>, vem: { userId: string; companyId: string }): Promise<Markning> {
  const ny = rensaMarkning({ ...markning(), ...m });
  await query(
    `INSERT INTO ai_lage (id, markning, andrad_av, andrad_at) VALUES (1, $1::jsonb, $2, now())
     ON CONFLICT (id) DO UPDATE SET markning = EXCLUDED.markning, andrad_av = EXCLUDED.andrad_av, andrad_at = EXCLUDED.andrad_at`,
    [JSON.stringify(ny), vem.userId],
  );
  await query("INSERT INTO audit_events (user_id, company_id, action, target, detail) VALUES ($1, $2, 'ai_markning', 'ai', $3::jsonb)", [vem.userId, vem.companyId, JSON.stringify(ny)]);
  g.nwAi = undefined;
  await laddaAiLage();
  nyMarkning();
  return ny;
}
