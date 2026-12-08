import { z } from "zod";
import { colorFrom, hexToRgb, type Rgb } from "@/lib/newwave/clubColor";
import { readData, updateJson } from "@/lib/newwave/workspace";

/**
 * Klubbens profil i klubbregistret (Christopher 7 december 2026): egna färger när de skrapade inte stämmer, och en egen
 * instruktion till agenterna, till exempel den ton klubben har i sina sociala medier. Ställs in på klubben i registret
 * och gäller för alla, inte per demomiljö.
 *
 * Ett rent tillägg: profilen ligger i en egen fil och läses bara av halsduksagenten (`scarfClub.ts`) och klubbagenten
 * (`klubbagent/route.ts`, agentsidan). Utan profil gör de exakt som förut. Registrets skrapade uppgifter, dess API och
 * wordmarkens färger (`wordmark/clubPrefs.ts`) rörs inte.
 *
 * Färgerna skrivs som hex, `rgb(…)` eller tre tal och sparas som hex; API:et ger dem också som RGB.
 */

const FILE = "newwave/clubs/profiler.json";
const ID = /^[a-z0-9-]{1,80}$/;
export const PROMPT_MAX = 1500;
/** Klubbens egen bildstil (lib/newwave/clubStyle.ts) – ersätter den analyserade. */
export const BILDSTIL_MAX = 800;
export const COLORS_MAX = 5;

export { colorFrom };
export type ProfileColor = { hex: string; rgb: Rgb };
export type ClubProfile = {
  /** Klubbens egna färger, eller null: då gäller de skrapade. */
  colors: ProfileColor[] | null;
  /** Klubbens egen instruktion till agenterna, eller null: då gäller standardtonen. */
  prompt: string | null;
  /** Klubbens egen bildstil för klubbflödets foton, eller null: då gäller den analyserade (clubStyle.ts). */
  bildstil: string | null;
  updatedAt: string | null;
};

export const profileColor = (hex: string): ProfileColor => ({ hex, rgb: hexToRgb(hex) });

/** Instruktionen som den sparas: utan styrtecken, högst `PROMPT_MAX` tecken. */
export const cleanPrompt = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .trim()
    .slice(0, PROMPT_MAX);

const HEX = /^#[0-9A-F]{6}$/;
const Stored = z.object({
  colors: z.array(z.string().regex(HEX)).min(1).max(COLORS_MAX).optional(),
  prompt: z.string().max(PROMPT_MAX).optional(),
  bildstil: z.string().max(BILDSTIL_MAX).optional(),
  updatedAt: z.string(),
});
type StoredT = z.infer<typeof Stored>;

async function readAll(): Promise<Record<string, StoredT>> {
  try {
    const raw = JSON.parse((await readData(FILE, { shared: true })) ?? "{}") as Record<string, unknown>;
    const out: Record<string, StoredT> = {};
    for (const [id, v] of Object.entries(raw)) {
      const r = Stored.safeParse(v);
      if (ID.test(id) && r.success) out[id] = r.data;
    }
    return out;
  } catch {
    return {};
  }
}

const viewOf = (s: StoredT | undefined): ClubProfile => ({
  colors: s?.colors?.map(profileColor) ?? null,
  prompt: s?.prompt || null,
  bildstil: s?.bildstil || null,
  updatedAt: s?.updatedAt ?? null,
});

export async function readClubProfile(id: string): Promise<ClubProfile> {
  if (!ID.test(id)) return viewOf(undefined);
  return viewOf((await readAll())[id]);
}

/**
 * Ändrar klubbens profil. `null` tar bort det egna och går tillbaka till de skrapade färgerna eller standardtonen;
 * `undefined` lämnar det som det är. Färgerna ska redan vara hex (`colorFrom`).
 */
export async function writeClubProfile(id: string, patch: { colors?: string[] | null; prompt?: string | null; bildstil?: string | null }): Promise<ClubProfile> {
  if (!ID.test(id)) throw new Error("Okänd klubb");
  const colors = patch.colors?.map((c) => colorFrom(c)).filter((c): c is string => !!c);
  if (patch.colors && (colors?.length !== patch.colors.length || patch.colors.length > COLORS_MAX)) throw new Error("Kontrollera färgerna");
  const all = await updateJson<Record<string, unknown>>(
    FILE,
    {},
    (cur) => {
      const old = Stored.safeParse(cur[id]);
      const prev: Partial<StoredT> = old.success ? old.data : {};
      const next: Partial<StoredT> = { ...prev };
      if (patch.colors !== undefined) {
        if (colors?.length) next.colors = [...new Set(colors)];
        else delete next.colors;
      }
      if (patch.prompt !== undefined) {
        const prompt = patch.prompt ? cleanPrompt(patch.prompt) : "";
        if (prompt) next.prompt = prompt;
        else delete next.prompt;
      }
      if (patch.bildstil !== undefined) {
        const bildstil = patch.bildstil ? cleanPrompt(patch.bildstil).slice(0, BILDSTIL_MAX) : "";
        if (bildstil) next.bildstil = bildstil;
        else delete next.bildstil;
      }
      const out = { ...cur };
      if (next.colors || next.prompt || next.bildstil) out[id] = { ...next, updatedAt: new Date().toISOString() };
      else delete out[id];
      return out;
    },
    { shared: true },
  );
  const r = Stored.safeParse(all[id]);
  return viewOf(r.success ? r.data : undefined);
}
