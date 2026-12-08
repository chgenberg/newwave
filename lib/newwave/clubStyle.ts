import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { CLUBS_DIR } from "./clubRegistry";
import { readClubProfile } from "./clubProfile";

/**
 * Klubbens bildstil (Christopher 7 december 2026): hur klubbens egna bilder ser ut – ljus, färgton, klubbfärgerna som
 * inslag i miljön, stämning – läst ur klubbens webbplats av `scripts/klubb-bildstil.ts` och sparad i registrets mapp
 * (`bildstil.json`, följer med när registret publiceras). Klubbflödets miljöbilder följer den. Platsen styr den inte:
 * den följer sporten (`settingOf({ exakt: true })`).
 *
 * Har någon skrivit en egen bildstil på klubben i registret (klubbprofilen) gäller den före den analyserade.
 */

export const BILDSTIL_FIL = "bildstil.json";

export type Bildstil = {
  /** Stilen till bildmodellen, på engelska. */
  stil: string;
  /** Samma sak med vanliga ord, på svenska, för registret. */
  beskrivning: string;
  farger: string[];
  /** Sporten modellen gissade på när registret saknar sport, annars null. */
  sport: string | null;
  /** "svag" när klubbens bilder sa lite om klubben (bildbank, bara loggor). */
  kvalitet: "bra" | "svag";
  /** Varifrån bilderna kom: "klubbregistret" och bildernas adresser. */
  kallor: string[];
  bilder: number;
  /** "ai": skriven av bildmodellen; "beraknad": uträknad ur bilderna med kod (gratis). Saknas på de första. */
  metod?: "ai" | "beraknad";
  at: string;
};

export type KlubbensBildstil = Bildstil & { egen: boolean };

let cache: { mtime: number; items: Record<string, Bildstil> } | null = null;

async function allaStilar(): Promise<Record<string, Bildstil>> {
  const fil = path.join(CLUBS_DIR, BILDSTIL_FIL);
  const info = await stat(fil).catch(() => null);
  if (!info) return {};
  if (cache?.mtime !== info.mtimeMs) {
    try {
      cache = { mtime: info.mtimeMs, items: (JSON.parse(await readFile(fil, "utf8")) as { items: Record<string, Bildstil> }).items ?? {} };
    } catch {
      return cache?.items ?? {};
    }
  }
  return cache.items;
}

/** Den analyserade bildstilen, utan klubbens egen ändring. */
export async function analyseradBildstil(id: string): Promise<Bildstil | null> {
  return (await allaStilar())[id] ?? null;
}

/** Bildstilen som gäller för klubben: den egna i registret om någon skrivit en, annars den analyserade, annars null. */
export async function klubbensBildstil(id: string): Promise<KlubbensBildstil | null> {
  const [analys, profil] = await Promise.all([analyseradBildstil(id), readClubProfile(id).catch(() => null)]);
  if (profil?.bildstil) return { ...(analys ?? { beskrivning: "", farger: [], sport: null, kvalitet: "bra", kallor: [], bilder: 0, at: profil.updatedAt ?? "" }), stil: profil.bildstil, egen: true };
  return analys ? { ...analys, egen: false } : null;
}
