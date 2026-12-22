import { type Db, query, tx } from "@/lib/poc/db";

/**
 * Ord som inte får stickas eller tryckas i kundens namn och texter, per bolag. Listan är tom från början: då är allt
 * som förut. Den gäller plagg och halsdukar, i shopparna, i beställningarna och genom order-API:et. Kunden får bara
 * veta att texten inte går att använda.
 */

export const ORD_FEL = "Texten kan inte användas.";
export const MAX_ORD = 2000;

/** Gemener utan accenter, och bara bokstäver och siffror med ett mellanslag mellan orden. */
export const nyckeln = (s: string) =>
  s
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .replace(/ø/g, "o")
    .replace(/đ/g, "d")
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Finns något av orden i texten? Ett ord spärras som helt ord eller ordföljd ("ass" spärrar inte "Lasse"), och också när
 * hela texten är ordet skrivet med mellanrum, streck eller punkter ("a s s").
 */
export function sparratOrd(text: string, ord: Iterable<string>): boolean {
  const t = nyckeln(text);
  if (!t) return false;
  const ihop = t.replace(/ /g, "");
  const omgiven = ` ${t} `;
  for (const o of ord) {
    if (!o) continue;
    if (omgiven.includes(` ${o} `) || ihop === o.replace(/ /g, "")) return true;
  }
  return false;
}

/** Bolagets spärrade ord, i bokstavsordning, som de skrevs. */
export async function sparradeOrd(companyId: string, db?: Db): Promise<string[]> {
  const rader = await query<{ ord: string }>("SELECT ord FROM sparrade_ord WHERE company_id = $1 ORDER BY nyckel", [companyId], db);
  return rader.map((r) => r.ord);
}

/** Ersätter bolagets lista: ett ord eller en ordföljd per rad (eller med komma emellan). */
export async function sparaOrd(companyId: string, text: string, av: string): Promise<{ antal: number; nya: number; borttagna: number } | { fel: string }> {
  const ord = new Map<string, string>();
  for (const rad of String(text ?? "").split(/[\n,;]+/)) {
    const o = rad.replace(/\s+/g, " ").trim().slice(0, 60);
    const n = nyckeln(o);
    if (n && !ord.has(n)) ord.set(n, o);
  }
  if (ord.size > MAX_ORD) return { fel: `Högst ${MAX_ORD.toLocaleString("sv-SE")} ord.` };
  return tx(async (db) => {
    const fanns = new Set((await query<{ nyckel: string }>("SELECT nyckel FROM sparrade_ord WHERE company_id = $1", [companyId], db)).map((r) => r.nyckel));
    const bort = [...fanns].filter((n) => !ord.has(n));
    if (bort.length) await query("DELETE FROM sparrade_ord WHERE company_id = $1 AND nyckel = ANY($2)", [companyId, bort], db);
    const nya = [...ord].filter(([n]) => !fanns.has(n));
    if (nya.length) await query("INSERT INTO sparrade_ord (company_id, nyckel, ord, satt_av) SELECT $1, n, o, $4 FROM unnest($2::text[], $3::text[]) AS t(n, o) ON CONFLICT DO NOTHING", [companyId, nya.map(([n]) => n), nya.map(([, o]) => o), av], db);
    return { antal: ord.size, nya: nya.length, borttagna: bort.length };
  });
}

/**
 * Får kunden använda texterna hos bolaget? Null när de går bra, annars skälet. Går listan inte att läsa nekas texten:
 * en spärr som någon har lagt in får inte släppa igenom för att databasen är nere.
 */
export async function textStopp(companyId: string | null | undefined, texter: readonly (string | null | undefined)[], db?: Db): Promise<string | null> {
  const med = texter.filter((t): t is string => Boolean(t?.trim()));
  if (!companyId || !med.length) return null;
  const rader = await query<{ nyckel: string }>("SELECT nyckel FROM sparrade_ord WHERE company_id = $1", [companyId], db);
  if (!rader.length) return null;
  const ord = rader.map((r) => r.nyckel);
  // Var text för sig, och alla ihop: ett ord delat på två rader är samma ord på halsduken.
  return med.some((t) => sparratOrd(t, ord)) || (med.length > 1 && sparratOrd(med.join(" "), ord)) ? ORD_FEL : null;
}
