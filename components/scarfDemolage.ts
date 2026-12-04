/**
 * Demoläget på halsduksagentens sida: knappen "Demo" uppe till höger. Valet sparas i webbläsaren, och när det är på
 * skickar sidan en rad med varje anrop som får servern att svara ur minnet (lib/scarfDemoMinne.ts) i stället för att
 * fråga modellerna. Flödet och sidan är desamma.
 */
const NYCKEL = "nw-halsduk-demo";

export const demoPa = () => {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(NYCKEL) === "1";
  } catch {
    return false;
  }
};

const lyssnare = new Set<() => void>();

/** För `useSyncExternalStore`: säger till när läget ändras, här eller i en annan flik. */
export const foljDemo = (f: () => void) => {
  lyssnare.add(f);
  window.addEventListener("storage", f);
  return () => {
    lyssnare.delete(f);
    window.removeEventListener("storage", f);
  };
};

export const sattDemo = (pa: boolean) => {
  try {
    if (pa) window.localStorage.setItem(NYCKEL, "1");
    else window.localStorage.removeItem(NYCKEL);
  } catch {
    // Utan lagring går läget inte att slå på.
  }
  for (const f of lyssnare) f();
};

/** Raden som följer med anropen när demoläget är på. */
export const demoHeaders = (): Record<string, string> => (demoPa() ? { "x-nw-demo": "1" } : {});
