import { klubbensBilder } from "@/lib/newwave/clubLink";
import { kontoNyckel } from "./kaka";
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
const API = ["/api/v1/b2b/"];
const under = (p: string, bas: string) => p === bas || p.startsWith(bas.endsWith("/") ? bas : `${bas}/`);

/** Får ett konto som bara når klubbarna i `klubbar` öppna adressen? Ren funktion. */
export function iPortalen(p: string, q: URLSearchParams, klubbar: string[]) {
  if (SIDOR.some((s) => under(p, s)) || API.some((s) => under(p, s))) return true;
  if (p === "/api/v1/craft/halsduk") return klubbar.includes(q.get("c") ?? "");
  return klubbar.some((id) => klubbensBilder(id, p, q));
}

/** `sparr`: klubbarna ett konto med klubbspärr når, null för personalen. `null` när sessionen inte gäller. */
export type KontoLage = { sparr: string[] | null } | null;

const TTL_MS = 30_000;
const MAX = 1000;
const minne = new Map<string, { till: number; lage: KontoLage }>();

/** Läget för kontot bakom kakan. Frågas i databasen högst var trettionde sekund per session, eftersom varje bild går genom proxyn. */
export async function kontoLage(kaka: string | undefined, nu = Date.now()): Promise<KontoLage> {
  const s = lasSessionskaka(kontoNyckel(), kaka, nu);
  if (!s) return null;
  const finns = minne.get(s.id);
  if (finns && finns.till > nu) return finns.lage;
  const inne = await inloggning(s.id);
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
