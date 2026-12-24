import { type Ordbok, type Oversattare, skapa, type Sprakkod } from "./motor";
import { type Granssnitt, lasSprak, SPRAK_KAKA } from "./sprak";

declare global {
  interface Window {
    /** Ordboken för sidans språk, från app/oversatt/ordbok. Finns inte på svenska. */
    nwOrdbok?: Ordbok;
  }
}

let klient: Oversattare | null | undefined;

/**
 * Språket i webbläsaren står i <html lang>. En sida som inte finns skickar Next utan den: då ritas allt här, och
 * språket läses ur cookien.
 */
const klientSprak = (): Granssnitt => lasSprak(document.documentElement.lang || new RegExp(`(?:^|; )${SPRAK_KAKA}=(\\w+)`).exec(document.cookie)?.[1]);

/**
 * Webbläsaren: språket står i <html lang>, och ordboken har laddats av skriptet i <head> före sidans kod. Hinner sidans
 * kod ändå före (ett asynkront skript som redan låg i cachen) hämtas ordboken på en gång ur cachen, så att det som
 * ritas här alltid är detsamma som servern skickade.
 */
function klientOversattare(): Oversattare | null {
  if (klient !== undefined) return klient;
  const sprak = klientSprak();
  if (sprak === "sv") return (klient = null);
  if (!window.nwOrdbok) {
    try {
      const x = new XMLHttpRequest();
      x.open("GET", document.documentElement.dataset.ordbok ?? `/oversatt/ordbok/${sprak}-000000000000.js`, false);
      x.send();
      if (x.status === 200) window.nwOrdbok = JSON.parse(x.responseText.slice(x.responseText.indexOf("{"), x.responseText.lastIndexOf("}") + 1)) as Ordbok;
    } catch {
      // Utan ordbok visas sidan på svenska.
    }
  }
  return (klient = window.nwOrdbok ? skapa(window.nwOrdbok, sprak) : null);
}

/** Sidans språk, på servern och i webbläsaren. */
export function sidansSprak(): Granssnitt {
  if (typeof window !== "undefined") return klientSprak();
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- som i oversattare()
  return (require("./server") as typeof import("./server")).serverSprak();
}

/** Sidans översättare, eller null på svenska. */
export function oversattare(): Oversattare | null {
  if (typeof window !== "undefined") return klientOversattare();
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- ordböckerna och Nexts lagring ska inte med till webbläsaren
  const s = require("./server") as typeof import("./server");
  const sprak = s.serverSprak();
  return sprak === "sv" ? null : s.serverOversattare(sprak as Sprakkod);
}

/** En text på sidans språk, där den inte ritas med JSX: `confirm(oversatt("Ta bort?"))`. */
export const oversatt = (s: string): string => oversattare()?.text(s) ?? s;
