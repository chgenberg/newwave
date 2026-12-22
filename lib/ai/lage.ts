import { query, tx } from "@/lib/poc/db";
import { type Sprak, texter } from "@/lib/sprak";
import { AI_FUNKTIONSLISTA, type AiFunktion, type AiRisk, isAiRisk } from "./funktioner";

export { AI_FUNKTIONER, type AiFunktion, isAiFunktion } from "./funktioner";

/**
 * AI-omkopplarna (New Waves riktlinjer för AI): en för all AI och en per funktion (lib/ai/funktioner.ts), per bolag.
 * Allt som använder AI frågar `hasOpenAIKey(funktion)` (lib/openai.ts) först; är funktionen avstängd svarar den nej,
 * precis som utan nyckel, och varje del går sin väg utan AI. Anropet till modellen frågar en gång till, för bolaget
 * bakom anropet. Bilderna ur bildmallarna (lib/bildmallar) använder aldrig AI.
 *
 * Bolagets val står i `ai_bolag`. Har bolaget inte valt gäller det gemensamma läget (`ai_lage`), och står inget där
 * heller gäller standarden: på, eller av med `AI_STANDARD=av` (New Waves miljö, där varje funktion slås på först när
 * New Wave godkänt den). `AI=av` i miljön stänger av AI oavsett vad som står i databasen. Det som går utan bolag –
 * demon, omvärldsbevakningen, den gemensamma inloggningen – hör till Craft (lib/konto/bolag.ts).
 *
 * Läget hålls i minnet; det läses när servern startar (instrumentation.ts) och sedan högst var femtonde sekund.
 */

const TTL = 15_000;
/** Bolaget för det som går utan konto, som i lib/konto/bolag.ts (som drar in Next och därför inte läses här). */
const HEMBOLAG = "craft";

/** Hur AI-bilder märks (leverantörssvaret 5.2.5): texten, ikonen och var märkningen står. Varje bolag kan ha sin egen (lib/ai/bolag.ts). */
export type Markning = { text: string; ikon: boolean; placering: "i" | "under" };
export const MARKNING_STANDARD: Markning = { text: "AI-genererad bild", ikon: true, placering: "i" };

type Val = Partial<Record<AiFunktion, boolean>>;
/** Ett bolags val. `av` är null när bolaget inte har valt. */
type BolagsVal = { av: boolean | null; funktioner: Val };
type Lage = { av: boolean; funktioner: Val; bolag: Map<string, BolagsVal>; markning: Markning; at: number };
const g = globalThis as unknown as { nwAi?: Lage; nwAiLaddar?: Promise<void> };

export const aiAvIMiljon = () => process.env.AI === "av";
const standard = () => process.env.AI_STANDARD !== "av";

/** Är all AI på för bolaget: bolagets eget val, annars det gemensamma. */
const alltPa = (l: Lage | undefined, bolag: string) => !(l?.bolag.get(bolag)?.av ?? l?.av ?? false);
const funktionPa = (l: Lage | undefined, bolag: string, f: AiFunktion) => l?.bolag.get(bolag)?.funktioner[f] ?? l?.funktioner[f] ?? standard();

/**
 * Får AI användas just nu – alls, eller för funktionen `f` – i bolaget (utan bolag: Craft)? Synkron: svarar med det
 * senast lästa läget och läser om det i bakgrunden när det är gammalt.
 */
export function aiPa(f?: AiFunktion, bolag?: string | null): boolean {
  if (aiAvIMiljon()) return false;
  if (!g.nwAi || Date.now() - g.nwAi.at > TTL) void laddaAiLage().catch(() => {});
  const b = bolag || HEMBOLAG;
  return alltPa(g.nwAi, b) && (!f || funktionPa(g.nwAi, b, f));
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
      const [[r], egna] = await Promise.all([
        query<{ av: boolean; funktioner: Val; markning: unknown }>("SELECT av, funktioner, markning FROM ai_lage WHERE id = 1"),
        query<{ company_id: string; av: boolean | null; funktioner: Val }>("SELECT company_id, av, funktioner FROM ai_bolag"),
      ]);
      g.nwAi = { av: Boolean(r?.av), funktioner: r?.funktioner ?? {}, bolag: new Map(egna.map((e) => [e.company_id, { av: e.av, funktioner: e.funktioner ?? {} }])), markning: rensaMarkning(r?.markning), at: Date.now() };
    } finally {
      g.nwAiLaddar = undefined;
    }
  })();
  return g.nwAiLaddar;
}

/** Godkännandet av en funktion: vem hos New Wave som sa ja, när det skrevs in, riskklassen och villkoren. */
export type AiGodkand = { av: string; at: string; risk?: AiRisk; villkor?: string };
export type AiLage = {
  pa: boolean;
  iMiljon: boolean;
  funktioner: Record<AiFunktion, boolean>;
  godkanda: Partial<Record<AiFunktion, AiGodkand>>;
  standard: boolean;
  markning: Markning;
  andradAv?: string;
  andradAt?: string;
};

const namnet = "coalesce(nullif(u.name, ''), u.email)";

/** Läser om läget efter en ändring: en läsning som började före ändringen räknas inte. */
async function lasOm(): Promise<void> {
  await g.nwAiLaddar?.catch(() => {});
  await laddaAiLage();
}

/** Läget i bolaget: bolagets val, och det gemensamma där bolaget inte har valt. */
export async function aiLage(bolag: string = HEMBOLAG): Promise<AiLage> {
  await lasOm();
  const l = g.nwAi as Lage | undefined;
  const [[egen], [gemensam]] = await Promise.all([
    query<{ godkanda: AiLage["godkanda"]; andrad_av: string | null; andrad_at: Date | null; namn: string | null }>(`SELECT a.godkanda, a.andrad_av, a.andrad_at, ${namnet} AS namn FROM ai_bolag a LEFT JOIN users u ON u.id = a.andrad_av WHERE a.company_id = $1`, [bolag]),
    query<{ andrad_av: string | null; andrad_at: Date | null; namn: string | null }>(`SELECT a.andrad_av, a.andrad_at, ${namnet} AS namn FROM ai_lage a LEFT JOIN users u ON u.id = a.andrad_av WHERE a.id = 1`),
  ]);
  const sist = egen?.andrad_at ? egen : gemensam;
  return {
    pa: !aiAvIMiljon() && alltPa(l, bolag),
    iMiljon: aiAvIMiljon(),
    funktioner: Object.fromEntries(AI_FUNKTIONSLISTA.map((f) => [f, funktionPa(l, bolag, f)])) as Record<AiFunktion, boolean>,
    godkanda: egen?.godkanda ?? {},
    standard: standard(),
    markning: l?.markning ?? MARKNING_STANDARD,
    ...(sist?.andrad_at ? { andradAv: sist.namn ?? (sist.andrad_av === "craft" ? "Craft" : undefined), andradAt: new Date(sist.andrad_at).toISOString() } : {}),
  };
}

type VemAndrar = { userId: string; companyId: string };

/** Sparar bolagets val och skriver det i händelseloggen, båda eller inget, och läser om läget, så att det gäller direkt. */
async function sattBolagsval(vem: VemAndrar, kolumner: string, varden: unknown[], action: string, detail: Record<string, unknown>) {
  await tx(async (db) => {
    await query(
      `INSERT INTO ai_bolag (company_id, andrad_av, andrad_at) VALUES ($1, $2, now()) ON CONFLICT (company_id) DO UPDATE SET andrad_av = EXCLUDED.andrad_av, andrad_at = EXCLUDED.andrad_at`,
      [vem.companyId, vem.userId],
      db,
    );
    await query(`UPDATE ai_bolag SET ${kolumner} WHERE company_id = $1`, [vem.companyId, ...varden], db);
    await query("INSERT INTO audit_events (user_id, company_id, action, target, detail) VALUES ($1, $2, $3, 'ai', $4::jsonb)", [vem.userId, vem.companyId, action, JSON.stringify(detail)], db);
  });
  await lasOm();
}

/** Slår på eller av all AI i bolaget. */
export const sattAiLage = (pa: boolean, vem: VemAndrar) => sattBolagsval(vem, "av = $2", [!pa], pa ? "ai_pa" : "ai_av", {});

/** Slår på eller av en AI-funktion i bolaget. */
export const sattAiFunktion = (f: AiFunktion, pa: boolean, vem: VemAndrar) => sattBolagsval(vem, "funktioner = funktioner || jsonb_build_object($2::text, $3::boolean)", [f, pa], pa ? "ai_pa" : "ai_av", { funktion: f });

/** Skriver in vem hos New Wave som har godkänt funktionen, eller tar bort det (tom text). */
export async function sattAiGodkand(f: AiFunktion, g: { av: string; risk?: string; villkor?: string }, vem: VemAndrar): Promise<void> {
  const namn = g.av.trim().slice(0, 120);
  const villkor = g.villkor?.trim().slice(0, 500);
  const ny: AiGodkand = { av: namn, at: new Date().toISOString(), ...(isAiRisk(g.risk) ? { risk: g.risk } : {}), ...(villkor ? { villkor } : {}) };
  if (namn) await sattBolagsval(vem, "godkanda = godkanda || jsonb_build_object($2::text, $3::jsonb)", [f, JSON.stringify(ny)], "ai_godkand", { funktion: f, godkandAv: namn, ...(ny.risk ? { risk: ny.risk } : {}), ...(villkor ? { villkor } : {}) });
  else await sattBolagsval(vem, "godkanda = godkanda - $2::text", [f], "ai_godkand", { funktion: f, godkandAv: null });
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
  await lasOm();
  nyMarkning();
  return ny;
}
