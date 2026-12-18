import { query } from "@/lib/poc/db";

/**
 * AI-omkopplaren (New Waves riktlinjer för AI): stänger av alla anrop till AI-modellerna på hela plattformen. Allt som
 * använder AI frågar `hasOpenAIKey()` (lib/openai.ts) först; med AI avstängd svarar den nej, precis som utan nyckel,
 * och varje del går sin väg utan AI. Bilderna ur bildmallarna (lib/bildmallar) använder aldrig AI.
 *
 * Läget står i databasen (`ai_lage`) och hålls i minnet; det läses när servern startar (instrumentation.ts) och sedan
 * högst var femtonde sekund. `AI=av` i miljön stänger av AI oavsett vad som står i databasen.
 */

const TTL = 15_000;
const g = globalThis as unknown as { nwAi?: { av: boolean; at: number }; nwAiLaddar?: Promise<void> };

export const aiAvIMiljon = () => process.env.AI === "av";

/** Får AI användas just nu? Synkron: svarar med det senast lästa läget och läser om det i bakgrunden när det är gammalt. */
export function aiPa(): boolean {
  if (aiAvIMiljon()) return false;
  if (!g.nwAi || Date.now() - g.nwAi.at > TTL) void laddaAiLage().catch(() => {});
  return !(g.nwAi?.av ?? false);
}

/** Läser läget ur databasen. Går det inte att läsa behålls det förra. */
export async function laddaAiLage(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  g.nwAiLaddar ??= (async () => {
    try {
      const [r] = await query<{ av: boolean }>("SELECT av FROM ai_lage WHERE id = 1");
      g.nwAi = { av: Boolean(r?.av), at: Date.now() };
    } finally {
      g.nwAiLaddar = undefined;
    }
  })();
  return g.nwAiLaddar;
}

export type AiLage = { pa: boolean; iMiljon: boolean; andradAv?: string; andradAt?: string };

export async function aiLage(): Promise<AiLage> {
  const [r] = await query<{ av: boolean; andrad_av: string | null; andrad_at: Date | null; namn: string | null }>(
    "SELECT a.av, a.andrad_av, a.andrad_at, coalesce(nullif(u.name, ''), u.email) AS namn FROM ai_lage a LEFT JOIN users u ON u.id = a.andrad_av WHERE a.id = 1",
  );
  g.nwAi = { av: Boolean(r?.av), at: Date.now() };
  return {
    pa: !aiAvIMiljon() && !r?.av,
    iMiljon: aiAvIMiljon(),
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
  g.nwAi = { av: !pa, at: Date.now() };
}
