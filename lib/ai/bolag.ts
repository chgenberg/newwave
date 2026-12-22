import { query } from "@/lib/poc/db";
import { designensBolag } from "@/lib/poc/store";
import { aiLage, type Markning, markning as gemensam, nyMarkning, rensaMarkning } from "./lage";

/**
 * AI-märkningen per bolag (tabellen ai_markning): texten, ikonen och placeringen, och adressen dit frågor om AI går.
 * Saknar bolaget en egen inställning gäller den gemensamma (lib/ai/lage.ts), som alla bolag hade förut. Märkningen
 * bränns in i bilderna (lib/ai/etikettBild.ts), så bilderna och filmerna har den i sin nyckel på disk.
 */

const TTL = 15_000;
type Rad = { markning: Markning; kontakt: string | null; at: number };
const g = globalThis as unknown as { nwAiBolag?: Map<string, Rad>; nwAiDesign?: Map<string, string> };
const cache = () => (g.nwAiBolag ??= new Map());

async function las(bolag: string): Promise<Rad> {
  const hit = cache().get(bolag);
  if (hit && Date.now() - hit.at < TTL) return hit;
  const [r] = await query<{ markning: unknown; kontakt: string | null }>("SELECT markning, kontakt FROM ai_markning WHERE company_id = $1", [bolag]);
  const rad: Rad = { markning: r?.markning ? rensaMarkning(r.markning) : (await aiLage()).markning, kontakt: r?.kontakt?.trim() || null, at: Date.now() };
  cache().set(bolag, rad);
  return rad;
}

/** Bolagets märkning. Går databasen inte att läsa gäller den gemensamma. */
export const markningFor = (bolag: string | null | undefined): Promise<Markning> => (bolag ? las(bolag).then((r) => r.markning, () => gemensam()) : Promise.resolve(gemensam()));

/** Adressen för frågor om AI: bolagets egen, annars serverns `AI_KONTAKT`. Saknas båda visas ingen adress – formuläret finns alltid. */
export async function aiKontakt(bolag: string | null | undefined): Promise<string | null> {
  const egen = bolag ? await egenAiKontakt(bolag) : null;
  return egen ?? (process.env.AI_KONTAKT?.trim() || null);
}

/** Bolagets egen adress för frågor om AI, eller null. */
export const egenAiKontakt = (bolag: string): Promise<string | null> => las(bolag).then((r) => r.kontakt, () => null);

/** Bolaget en design hör till byter aldrig, så det läses en gång. */
async function bolagetFor(designId: string): Promise<string | null> {
  const m = (g.nwAiDesign ??= new Map());
  const hit = m.get(designId);
  if (hit) return hit;
  const bolag = await designensBolag(designId).catch(() => null);
  if (bolag) m.set(designId, bolag);
  return bolag;
}
/** `strikt`: går märkningen inte att läsa är det ett fel, och inte den gemensamma. För den som räknar fram filnamn ur den. */
export const markningForDesign = async (designId: string, strikt = false): Promise<Markning> => {
  if (!strikt) return markningFor(await bolagetFor(designId));
  const bolag = await designensBolag(designId);
  return bolag ? (await las(bolag)).markning : gemensam();
};

/** Glöm det lästa (efter en ändring, och i proven). */
export const glomAiBolag = () => {
  g.nwAiBolag = undefined;
  g.nwAiDesign = undefined;
};

/** Sparar bolagets märkning och skriver det i händelseloggen. */
export async function sattBolagsMarkning(bolag: string, m: Partial<Markning>, userId: string): Promise<Markning> {
  const ny = rensaMarkning({ ...(await markningFor(bolag)), ...m });
  await query(
    `INSERT INTO ai_markning (company_id, markning, andrad_av, andrad_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (company_id) DO UPDATE SET markning = EXCLUDED.markning, andrad_av = EXCLUDED.andrad_av, andrad_at = EXCLUDED.andrad_at`,
    [bolag, JSON.stringify(ny), userId],
  );
  await query("INSERT INTO audit_events (user_id, company_id, action, target, detail) VALUES ($1, $2, 'ai_markning', 'ai', $3::jsonb)", [userId, bolag, JSON.stringify(ny)]);
  glomAiBolag();
  nyMarkning();
  return ny;
}

/** Sparar adressen för frågor om AI. Tom text tar bort den. */
export async function sattAiKontakt(bolag: string, kontakt: string, userId: string): Promise<void> {
  const ny = kontakt.trim().slice(0, 200) || null;
  await query(
    `INSERT INTO ai_markning (company_id, kontakt, andrad_av, andrad_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (company_id) DO UPDATE SET kontakt = EXCLUDED.kontakt, andrad_av = EXCLUDED.andrad_av, andrad_at = EXCLUDED.andrad_at`,
    [bolag, ny, userId],
  );
  await query("INSERT INTO audit_events (user_id, company_id, action, target, detail) VALUES ($1, $2, 'ai_kontakt', 'ai', $3::jsonb)", [userId, bolag, JSON.stringify({ satt: Boolean(ny) })]);
  glomAiBolag();
}

// ── Anmälningarna ───────────────────────────────────────────────────────────

/** Sidorna klubbar och kunder ser, där man kan anmäla ett fel eller en saknad märkning. */
export const ANMALAN_SIDOR = { material: "Delat material", portal: "Portalen", forslag: "Förslag", salj: "Säljmaterial" } as const;
export type AnmalanSida = keyof typeof ANMALAN_SIDOR;
export const isAnmalanSida = (v: unknown): v is AnmalanSida => typeof v === "string" && v in ANMALAN_SIDOR;

export type Anmalan = { id: string; sida: AnmalanSida; ref: string | null; clubName: string | null; meddelande: string; epost: string | null; at: string; klar: boolean };

/** Så många anmälningar per timme tar ett bolag emot: sidorna är öppna, och tabellen ska inte gå att fylla. */
export const ANMALAN_PER_TIMME = 30;

/** Sparar en anmälan. Ger false när bolagets gräns för timmen är nådd. */
export async function sparaAnmalan(a: { bolag: string; sida: AnmalanSida; ref?: string | null; clubId?: string | null; clubName?: string | null; meddelande: string; epost?: string | null }): Promise<boolean> {
  const rows = await query(
    `INSERT INTO ai_anmalan (company_id, sida, ref, club_id, club_name, meddelande, epost)
     SELECT $1, $2, $3, $4, $5, $6, $7 WHERE (SELECT count(*) FROM ai_anmalan WHERE company_id = $1 AND at > now() - interval '1 hour') < $8 RETURNING id`,
    [a.bolag, a.sida, a.ref ?? null, a.clubId ?? null, a.clubName ?? null, a.meddelande.trim().slice(0, 2000), a.epost?.trim().slice(0, 200) || null, ANMALAN_PER_TIMME],
  );
  return rows.length > 0;
}

/** Bolagets anmälningar, de som väntar först. */
export async function anmalningar(bolag: string, limit = 50): Promise<Anmalan[]> {
  const rows = await query<{ id: string; sida: AnmalanSida; ref: string | null; club_name: string | null; meddelande: string; epost: string | null; at: Date; klar_at: Date | null }>(
    "SELECT id, sida, ref, club_name, meddelande, epost, at, klar_at FROM ai_anmalan WHERE company_id = $1 ORDER BY (klar_at IS NOT NULL), at DESC LIMIT $2",
    [bolag, limit],
  );
  return rows.map((r) => ({ id: String(r.id), sida: r.sida, ref: r.ref, clubName: r.club_name, meddelande: r.meddelande, epost: r.epost, at: new Date(r.at).toISOString(), klar: Boolean(r.klar_at) }));
}

/** Markerar en anmälan som klar (eller öppnar den igen). Ger false när den inte finns i bolaget. */
export async function klarAnmalan(bolag: string, id: string, klar: boolean, userId: string): Promise<boolean> {
  if (!/^\d{1,18}$/.test(id)) return false;
  const rows = await query("UPDATE ai_anmalan SET klar_at = CASE WHEN $3 THEN now() END, klar_av = CASE WHEN $3 THEN $4::text END WHERE id = $2 AND company_id = $1 RETURNING id", [bolag, id, klar, userId]);
  return rows.length > 0;
}
