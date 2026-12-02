import type { NwgLage } from "./types";

/**
 * Inställningarna för kopplingen mot New Waves Merch API, ur miljön (docs/merch-api-plan.md, avsnitt 2). Läses vid
 * varje anrop, så att en ändrad variabel gäller direkt och så att skripten kan läsa in .env.local själva. Allt utom
 * hemligheten har standardvärden. Hemlighetens värde lämnar aldrig den här filen och klienten (client.ts): `nwgLage()`
 * säger bara om den finns.
 *
 * Uppladdningen är avstängd tills `NWG_SEND` sätts. Utan den hämtar vi bara. `NWG_SEND=dryrun` släpper bara igenom
 * kontrollen hos New Wave (`PUT /styles/…?dryRun=true`, där inget sparas). `NWG_SEND=1` släpper igenom allt: en
 * produkt som laddas upp blir säljbar direkt och syns för Intersport – det finns ingen testbutik.
 */

export const STANDARD_TOKEN_URL = "https://id.gateway.nwg.se/connect/token";
export const STANDARD_MERCH_URL = "https://merch.gateway.nwg.se";
export const STANDARD_CLIENT_ID = "nextwave-merch";
export const STANDARD_SCOPE = "merch";
export const STANDARD_BUTIK = "nextwave";

/** Det som behövs för anropen, utan hemligheten. */
export type NwgInstallning = {
  /** Inloggningstjänstens adress för token, eller null när `NWG_TOKEN_URL` är ogiltig. */
  tokenUrl: string | null;
  /** API:ets adress utan avslutande snedstreck, eller null när `NWG_MERCH_URL` är ogiltig. */
  merchUrl: string | null;
  clientId: string;
  scope: string;
  /** Butiken som våra produkter hör till (`shop` i API:et). */
  butik: string;
};

const env = (name: string) => process.env[name]?.trim() || undefined;

/**
 * En https-adress utan inloggning, frågetecken och #, eller null. Utanför produktion godtas också http mot den egna
 * datorn, för låtsasservern (scripts/nwg-mock.mjs).
 */
function httpsAdress(raw: string): string | null {
  try {
    const u = new URL(raw);
    const egen = process.env.NODE_ENV !== "production" && u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost");
    if ((u.protocol !== "https:" && !egen) || u.username || u.password || u.search || u.hash) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function nwgInstallning(): NwgInstallning {
  return {
    tokenUrl: httpsAdress(env("NWG_TOKEN_URL") ?? STANDARD_TOKEN_URL),
    merchUrl: httpsAdress(env("NWG_MERCH_URL") ?? STANDARD_MERCH_URL)?.replace(/\/+$/, "") ?? null,
    clientId: env("NWG_CLIENT_ID") ?? STANDARD_CLIENT_ID,
    scope: env("NWG_SCOPE") ?? STANDARD_SCOPE,
    butik: env("NWG_SHOP_ID") ?? STANDARD_BUTIK,
  };
}

/** Läget för Crafts integrationssida och för klienten: går API:et att nå, och är uppladdningen påslagen? Aldrig några värden ur miljön i `problem`. */
export function nwgLage(): NwgLage {
  const i = nwgInstallning();
  const problem: string[] = [];
  if (!i.tokenUrl) problem.push("NWG_TOKEN_URL är ingen giltig https-adress (utan frågetecken, # och inloggning i adressen)");
  if (!i.merchUrl) problem.push("NWG_MERCH_URL är ingen giltig https-adress (utan frågetecken, # och inloggning i adressen)");
  if (!env("NWG_CLIENT_SECRET")) problem.push("NWG_CLIENT_SECRET saknas: hemligheten till New Waves Merch API");
  const skickar = env("NWG_SEND") === "1";
  return { redo: problem.length === 0, skickar, kontrollerar: skickar || env("NWG_SEND")?.toLowerCase() === "dryrun", adress: i.merchUrl ?? "", butik: i.butik, problem };
}

/** Hemligheten till inloggningstjänsten. Bara för klienten (client.ts); skrivs aldrig ut och skickas bara till `NWG_TOKEN_URL`. */
export const nwgHemlighet = (): string | null => env("NWG_CLIENT_SECRET") ?? null;
