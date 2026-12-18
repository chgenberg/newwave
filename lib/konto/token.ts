import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Hemligheter för konton: slumpade id:n, hashar och den signerade sessionskakan. Rena funktioner med nyckeln som
 * argument, så att de går att prova utan miljö.
 *
 * Sessionskakan är `<id>.<utgång>.<signatur>`. Id:t är slumpat och lagras bara som hash i databasen. Signaturen och
 * utgången låter proxyn avvisa påhittade eller utgångna kakor utan att fråga databasen; databasen avgör sedan om
 * sessionen fortfarande gäller (utloggning, borttagen användare).
 */

/** Slumpat värde, 32 byte, i base64url. */
export const slump = (bytes = 32) => randomBytes(bytes).toString("base64url");

/** Hash som lagras i stället för själva värdet. */
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");

const signatur = (nyckel: string, kropp: string) => createHmac("sha256", nyckel).update(`nw-konto:${kropp}`).digest("base64url");

const lika = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Kakan för sessionen `id` som går ut vid `utgar` (millisekunder). */
export function sessionskaka(nyckel: string, id: string, utgar: number) {
  const kropp = `${id}.${Math.floor(utgar)}`;
  return `${kropp}.${signatur(nyckel, kropp)}`;
}

/** Sessionens id om kakan är signerad med nyckeln och inte har gått ut, annars null. */
export function lasSessionskaka(nyckel: string, kaka: string | undefined | null, nu = Date.now()): { id: string; utgar: number } | null {
  if (!kaka || kaka.length > 300) return null;
  const delar = kaka.split(".");
  if (delar.length !== 3) return null;
  const [id, utgar, sig] = delar;
  if (!/^[A-Za-z0-9_-]{20,}$/.test(id) || !/^\d{10,16}$/.test(utgar)) return null;
  if (!lika(sig, signatur(nyckel, `${id}.${utgar}`))) return null;
  const tid = Number(utgar);
  return tid > nu ? { id, utgar: tid } : null;
}

/** Ett litet värde (t.ex. inloggningens tillstånd mot Entra) signerat med nyckeln och med utgångstid. */
export function signera(nyckel: string, data: unknown, utgar: number) {
  const kropp = Buffer.from(JSON.stringify({ d: data, u: Math.floor(utgar) })).toString("base64url");
  return `${kropp}.${signatur(nyckel, `s:${kropp}`)}`;
}

/** Värdet om signaturen stämmer och tiden inte har gått ut, annars null. */
export function lasSignerad<T>(nyckel: string, varde: string | undefined | null, nu = Date.now()): T | null {
  if (!varde || varde.length > 4000) return null;
  const [kropp, sig, extra] = varde.split(".");
  if (!kropp || !sig || extra !== undefined || !lika(sig, signatur(nyckel, `s:${kropp}`))) return null;
  try {
    const { d, u } = JSON.parse(Buffer.from(kropp, "base64url").toString("utf8")) as { d: T; u: number };
    return typeof u === "number" && u > nu ? d : null;
  } catch {
    return null;
  }
}
