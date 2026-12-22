import { klubbensBilder } from "@/lib/newwave/clubLink";
import { kontoNyckel } from "./kaka";
import { type KontoLage, kontoMinne } from "./kontoMinne";
import { anvandarensKlubbar, inloggning } from "./repo";
import { arKlubbsparr } from "./roller";
import { lasSessionskaka } from "./token";

/**
 * Proxyns spärr för konton med klubbspärr (säljare, partner, klubb). De flesta sidor och API:er på sajten är gjorda för
 * personalen och demon och har ingen egen rollkontroll; utan spärren skulle ett klubbkonto nå dem alla, eftersom
 * kontots kaka släpper in förbi lösenordet. Ett sådant konto når därför bara portalen, sitt konto, orderexporten och
 * bilderna av sina egna klubbars produkter. Sidorna kontrollerar själva rollen och klubbarna igen.
 */

const SIDOR = ["/portal", "/konto", "/logga-in"];
/** Bilden av ett plagg med namn kontrollerar själv klubben (lib/koppling/bildatkomst.ts). */
const API = ["/api/v1/b2b/", "/api/v1/namn/bild"];
const under = (p: string, bas: string) => p === bas || p.startsWith(bas.endsWith("/") ? bas : `${bas}/`);

/** Får ett konto som bara når klubbarna i `klubbar` öppna adressen? Ren funktion. */
export function iPortalen(p: string, q: URLSearchParams, klubbar: string[]) {
  if (SIDOR.some((s) => under(p, s)) || API.some((s) => under(p, s))) return true;
  if (p === "/api/v1/craft/halsduk") return klubbar.includes(q.get("c") ?? "");
  return klubbar.some((id) => klubbensBilder(id, p, q));
}

/** `sparr`: klubbarna ett konto med klubbspärr når, null för personalen. `null` när sessionen inte gäller. */
export type { KontoLage } from "./kontoMinne";

const TTL_MS = 30_000;
const MAX = 1000;
const minne = kontoMinne;

/**
 * Läget för kontot bakom kakan. En sida (`farsk`) frågar alltid databasen, så att ett byte av bolag eller en ändrad
 * roll gäller direkt. Bilderna och API-anropen på sidan använder svaret i högst trettio sekunder.
 */
export async function kontoLage(kaka: string | undefined, { farsk = false, nu = Date.now() }: { farsk?: boolean; nu?: number } = {}): Promise<KontoLage> {
  const s = lasSessionskaka(kontoNyckel(), kaka, nu);
  if (!s) return null;
  const finns = minne.get(s.id);
  if (!farsk && finns && finns.till > nu) return finns.lage;
  let inne: Awaited<ReturnType<typeof inloggning>>;
  try {
    inne = await inloggning(s.id);
  } catch (e) {
    // Utan databasen går det inte att veta vad kontot får nå: då släpps ingen in, och nästa anrop frågar igen.
    console.error("konto/sparr", e instanceof Error ? e.message : e);
    return null;
  }
  let lage: KontoLage = null;
  if (inne) {
    // Utan valt bolag gäller spärren när alla roller har den (eller när ingen roll finns kvar).
    const sparrad = inne.role ? arKlubbsparr(inne.role) : inne.memberships.every((m) => arKlubbsparr(m.role));
    lage = { sparr: !sparrad ? null : inne.company ? await anvandarensKlubbar(inne.user.id, inne.company.id) : [] };
  }
  if (minne.size >= MAX) for (const [k, v] of minne) if (v.till <= nu || minne.size >= MAX) minne.delete(k);
  minne.set(s.id, { till: nu + TTL_MS, lage });
  return lage;
}
