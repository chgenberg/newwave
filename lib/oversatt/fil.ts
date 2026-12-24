import { createHash } from "node:crypto";
import type { Ordbok, Sprakkod } from "./motor";
import { ordbok } from "./server";

/** Ordboken som webbläsaren laddar: ett skript per språk. Adressen bär innehållets hash, så att den kan sparas för alltid. */
const g = globalThis as unknown as { nwOrdboksfil?: Partial<Record<Sprakkod, { bok: Ordbok; kropp: string; adress: string }>> };

export function ordboksfil(s: Sprakkod): { kropp: string; adress: string } {
  const alla = (g.nwOrdboksfil ??= {});
  const bok = ordbok(s);
  if (alla[s]?.bok !== bok) {
    // "</script" kan inte stå i en text, men < skrivs om för säkerhets skull.
    const kropp = `window.nwOrdbok=${JSON.stringify(bok).replace(/</g, "\\u003c")};`;
    alla[s] = { bok, kropp, adress: `/oversatt/ordbok/${s}-${createHash("sha256").update(kropp).digest("hex").slice(0, 12)}.js` };
  }
  return alla[s]!;
}
