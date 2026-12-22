import type { Insyn } from "@/lib/b2b/insyn";
import { newId, query, tx } from "@/lib/poc/db";
import { farForslag, type Forslag } from "./forslag";
import { isSvar, type Kundsvar, type Svar, type Varusvar } from "./typer";

/**
 * Kundens svar på ett förslag (krav 14.3): gillar eller vill ändra, för hela förslaget och per produkt, med egna ord.
 * Kunden har ingen inloggning. Länken avgör vilket förslag svaret hör till, antalet svar är begränsat, och det sparas
 * inget om den som svarar – varken adress eller webbläsare – utöver det den själv skriver. Svaren gallras
 * (lib/b2b/gallring.ts) och försvinner med förslaget.
 */
export const MAX_SVAR = 12;
/** Så många svar per timme, så att länken inte går att fylla på en gång. */
const PER_TIMME = 6;
export const MAX_KOMMENTAR = 1500;

export type NyttSvar = { svar: Svar; kommentar: string; varor: { id: string; svar?: Svar; kommentar: string }[] };

const ren = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max) : "");

/** Läser svaret ur ett anrop. Null när det inte säger något. */
export function lasNyttSvar(v: unknown): NyttSvar | null {
  const o = (v ?? {}) as Record<string, unknown>;
  if (!isSvar(o.svar)) return null;
  const varor = (Array.isArray(o.varor) ? o.varor : []).slice(0, 120).flatMap((r): NyttSvar["varor"] => {
    const x = (r ?? {}) as Record<string, unknown>;
    if (typeof x.id !== "string" || !x.id || x.id.length > 80) return [];
    const kommentar = ren(x.kommentar, 600);
    return isSvar(x.svar) || kommentar ? [{ id: x.id, ...(isSvar(x.svar) ? { svar: x.svar } : {}), kommentar }] : [];
  });
  return { svar: o.svar, kommentar: ren(o.kommentar, MAX_KOMMENTAR), varor };
}

/** Sparar svaret. `varor` är förslagets produkter som kunden ser dem: svar på något annat sparas inte. */
export async function sparaSvar(f: Pick<Forslag, "id" | "companyId">, s: NyttSvar, varor: { id: string; titel: string }[]): Promise<{ ok: true } | { fel: "fler" | "stund" }> {
  const titlar = new Map(varor.map((v) => [v.id, v.titel]));
  const rader: Varusvar[] = s.varor.flatMap((v) => (titlar.has(v.id) ? [{ id: v.id, titel: titlar.get(v.id)!, ...(v.svar ? { svar: v.svar } : {}), kommentar: v.kommentar }] : []));
  // Ett svar i taget per förslag: gränserna gäller också när flera kommer på samma gång.
  return tx(async (db) => {
    const [finns] = await query("SELECT 1 FROM proposals WHERE id = $1 FOR UPDATE", [f.id], db);
    if (!finns) return { fel: "fler" };
    const [n] = await query<{ alla: string; timme: string }>("SELECT count(*) AS alla, count(*) FILTER (WHERE created_at > now() - interval '1 hour') AS timme FROM proposal_replies WHERE proposal_id = $1", [f.id], db);
    if (Number(n.alla) >= MAX_SVAR) return { fel: "fler" };
    if (Number(n.timme) >= PER_TIMME) return { fel: "stund" };
    await query("INSERT INTO proposal_replies (id, proposal_id, company_id, svar, kommentar, varor) VALUES ($1, $2, $3, $4, $5, $6::jsonb)", [newId("ks"), f.id, f.companyId, s.svar, s.kommentar, JSON.stringify(rader)], db);
    return { ok: true };
  });
}

/**
 * Säljaren (eller partnern) och personalen har var sin markering: att Craft öppnat ett svar betyder inte att säljaren
 * har läst det. `insyn` saknas för personalen.
 */
const last = (insyn: Insyn | undefined) => (insyn ? "sedd_at" : "personal_sedd_at");

const till = (r: Record<string, unknown>, insyn: Insyn | undefined): Kundsvar => ({ id: String(r.id), svar: isSvar(r.svar) ? r.svar : "andra", kommentar: String(r.kommentar ?? ""), varor: (r.varor as Varusvar[]) ?? [], sedd: Boolean(r[last(insyn)]), at: new Date(r.created_at as string).toISOString() });

/** Svaren på förslagen, de senaste först. Den som anropar har kontrollerat rätten till förslagen. */
export async function svarPa(ids: string[], insyn: Insyn | undefined): Promise<Map<string, Kundsvar[]>> {
  const ut = new Map<string, Kundsvar[]>();
  if (!ids.length) return ut;
  for (const r of await query("SELECT * FROM proposal_replies WHERE proposal_id = ANY($1) ORDER BY created_at DESC", [ids])) ut.set(String(r.proposal_id), [...(ut.get(String(r.proposal_id)) ?? []), till(r, insyn)]);
  return ut;
}

export async function markeraSedda(forslag: string, insyn: Insyn | undefined): Promise<void> {
  await query(`UPDATE proposal_replies SET ${last(insyn)} = now() WHERE proposal_id = $1 AND ${last(insyn)} IS NULL`, [forslag]);
}

/** Antalet förslag med svar som man själv inte har läst, för menyn. */
export async function olastaSvar(companyId: string, insyn: Insyn | undefined): Promise<number> {
  const rader = await query<{ club_id: string; skapad_av: string; kund_id: string | null; customer_id: string | null }>(`SELECT DISTINCT p.id, p.club_id, p.skapad_av, p.kund_id, p.customer_id FROM proposal_replies r JOIN proposals p ON p.id = r.proposal_id WHERE r.company_id = $1 AND r.${last(insyn)} IS NULL`, [companyId]);
  return rader.filter((r) => farForslag({ clubId: r.club_id, skapadAv: r.skapad_av, kundId: r.kund_id, nyKund: r.customer_id }, insyn)).length;
}
