import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import da from "./ordbok/da.json";
import de from "./ordbok/de.json";
import nb from "./ordbok/nb.json";
import { type Ordbok, type Oversattare, skapa, type Sprakkod } from "./motor";
import { type Granssnitt, lasSprak, SPRAK_KAKA } from "./sprak";

/**
 * Språket medan en sida ritas på servern. JSX ritas synkront, och Next har bara cookies() som löfte; därför läses
 * cookien ur samma lagring som cookies() själv läser. Bara sidor översätts: filer, API-svar och utskick är alltid
 * som koden skriver dem. Finns inte lagringen (ett skript, ett test) är språket svenska.
 * tests/oversatt.test.ts säger till om en ny version av Next flyttar lagringen.
 */
export function serverSprak(): Granssnitt {
  if (!workAsyncStorage.getStore()?.page.endsWith("/page")) return "sv";
  const s = workUnitAsyncStorage.getStore();
  return s?.type === "request" ? lasSprak(s.cookies.get(SPRAK_KAKA)?.value) : "sv";
}

const ORDBOCKER = { nb, da, de } as unknown as Record<Sprakkod, Ordbok>;
export const ordbok = (s: Sprakkod): Ordbok => ORDBOCKER[s];

const g = globalThis as unknown as { nwOversattare?: Partial<Record<Sprakkod, { bok: Ordbok; o: Oversattare }>>; nwSaknas?: Set<string> };

export function serverOversattare(s: Sprakkod): Oversattare {
  const alla = (g.nwOversattare ??= {});
  const bok = ordbok(s);
  if (alla[s]?.bok !== bok) alla[s] = { bok, o: skapa(bok, s) };
  return alla[s]!.o;
}
