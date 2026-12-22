import { AsyncLocalStorage } from "node:async_hooks";
import type { AiFunktion } from "./funktioner";

/**
 * Vad ett AI-anrop gäller: bolaget, personen, designen, klubben och produkten. Den som sätter igång arbetet anger det
 * (`medAi`), och anropet till modellen (lib/openai.ts) läser det långt längre in, för omkopplaren och för loggen. Utan
 * sammanhang används inloggningen bakom anropet (lib/ai/logg.ts).
 */
export type AiSammanhang = {
  companyId?: string | null;
  vem?: { id: string | null; namn: string };
  designId?: string | null;
  clubId?: string | null;
  clubProductId?: string | null;
  /** Det som raden hör till: utkastet, läsningen eller wordmarket. */
  ref?: string | null;
  detalj?: Record<string, unknown>;
};

/** Sparade resultat som använts igen i sammanhanget, räknade per funktion och modell. Skrivs som en rad när det är klart. */
export type Sparade = Map<string, { funktion: AiFunktion; modell: string; antal: number }>;
export type Lagrat = AiSammanhang & { sparade: Sparade; /** Den senast loggade raden. */ kvitto: { id: string | null } };

const g = globalThis as unknown as { nwAiSammanhang?: AsyncLocalStorage<Lagrat> };
export const lager = (g.nwAiSammanhang ??= new AsyncLocalStorage<Lagrat>());
export const aiSammanhang = (): Lagrat | undefined => lager.getStore();

/** Räknar ett sparat AI-resultat som används igen. Utanför ett sammanhang räknas det inte: att bara visa det är ingen användning. */
export function aiSparat(funktion: AiFunktion, modell: string): void {
  const s = lager.getStore();
  if (!s) return;
  const nyckel = `${funktion}|${modell}`;
  const rad = s.sparade.get(nyckel);
  if (rad) rad.antal++;
  else s.sparade.set(nyckel, { funktion, modell, antal: 1 });
}
