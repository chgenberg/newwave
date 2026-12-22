import { type Db, query, tx } from "@/lib/poc/db";
import { mejlaBestallaren } from "./besked";
import { loggaOrder } from "./handelser";
import { raknaLagret } from "./lager";
import { B2bError, B2B_STATUS_NAMN, type B2bStatus, hamtaOrder, type Sparning } from "./order";

/**
 * Orderns läge efter att den skickats (krav 11.4): från New Waves orderflöde (POST /api/v1/b2b/status) eller satt för
 * hand av personalen, med transportör, kollinummer och länk.
 *
 * Orderflödets besked kan komma i fel ordning eller två gånger. Samma besked räknas en gång (`eventKey`), och ett äldre
 * besked flyttar aldrig ordern bakåt; det loggas, och spårningen i det sparas. Personalen kan rätta läget åt båda håll.
 */
export const EFTER_SKICKAD = ["skickad", "behandlas", "pa_vag", "levererad", "avvikelse", "avbruten"] as const satisfies readonly B2bStatus[];
export type EfterSkickad = (typeof EFTER_SKICKAD)[number];
export const isEfterSkickad = (s: unknown): s is EfterSkickad => EFTER_SKICKAD.includes(s as EfterSkickad);

const RANG: Partial<Record<B2bStatus, number>> = { bekraftad: 0, avvikelse: 0, skickad: 1, behandlas: 2, pa_vag: 3, levererad: 4 };

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
/** Spårningen med bara det som går att visa: länken ska vara en webbadress. */
export function rensaSparning(s: Partial<Record<keyof Sparning, unknown>> | null | undefined): Sparning {
  const [transportor, nummer, lank] = [text(s?.transportor, 80), text(s?.nummer, 120), text(s?.lank, 500)];
  return { ...(transportor ? { transportor } : {}), ...(nummer ? { nummer } : {}), ...(lank && /^https?:\/\/[^\s"'<>]+$/i.test(lank) ? { lank } : {}) };
}

export type StatusSvar = { id: string; number: string; status: B2bStatus; andrad: boolean; dubblett?: boolean };

export async function uppdateraStatus(p: { id?: string; number?: string; companyId?: string; status: EfterSkickad; text?: string; sparning?: Sparning; referens?: string; kalla: "person" | "flode"; av?: string; eventKey?: string; at?: Date }): Promise<StatusSvar> {
  const svar = await tx(async (db: Db): Promise<StatusSvar & { companyId: string }> => {
    const [o] = await query<{ id: string; number: string; company_id: string; status: B2bStatus; sparning: Sparning }>(
      "SELECT id, number, company_id, status, sparning FROM b2b_orders WHERE ($1::text IS NULL OR id = $1) AND ($2::text IS NULL OR number = $2) AND ($3::text IS NULL OR company_id = $3) AND ($1::text IS NOT NULL OR $2::text IS NOT NULL) FOR UPDATE",
      [p.id ?? null, p.number ?? null, p.companyId ?? null],
      db,
    );
    if (!o) throw new B2bError("Ordern finns inte.", 404);
    const grund = { id: o.id, number: o.number, companyId: o.company_id };
    const flode = p.kalla === "flode";
    if (p.eventKey && (await query("SELECT 1 FROM b2b_order_events WHERE event_key = $1", [p.eventKey], db)).length) return { ...grund, status: o.status, andrad: false, dubblett: true };
    const nu = RANG[o.status];
    if (nu === undefined || (flode && o.status === "levererad" && !["levererad", "avvikelse"].includes(p.status))) throw new B2bError(`Ordern är ${B2B_STATUS_NAMN[o.status].toLowerCase()} och läget går inte att ändra.`, 409);
    const till = RANG[p.status];
    // Ett besked från orderflödet som är äldre än det som senast flyttade ordern: ett sent "nekad" eller "avbruten"
    // stoppar inte en order som gått vidare, och ett sent "i produktion" häver inte en avvikelse.
    const gammalt = flode && p.at ? (await query("SELECT 1 FROM b2b_order_events WHERE order_id = $1 AND kalla = 'flode' AND at > $2 AND NOT detail ? 'oandrad' LIMIT 1", [o.id, p.at], db)).length > 0 : false;
    const flytta = p.status !== o.status && !gammalt && (!flode || p.status === "avvikelse" || p.status === "avbruten" || (till ?? 0) > nu);
    const sparning = { ...o.sparning, ...(p.sparning ?? {}) };
    const status = flytta ? p.status : o.status;
    await query(
      `UPDATE b2b_orders SET status = $2, sparning = $3, extern_ref = coalesce($4, extern_ref), skickad_at = CASE WHEN $5::boolean THEN coalesce(skickad_at, now()) ELSE skickad_at END,
         avvikelse = CASE WHEN $6::boolean THEN $7 ELSE avvikelse END, updated_at = now() WHERE id = $1`,
      [o.id, status, JSON.stringify(sparning), text(p.referens, 120) ?? null, (RANG[status] ?? 0) >= 1, flytta, status === "avvikelse" || status === "avbruten" ? (text(p.text, 1000) ?? null) : null],
      db,
    );
    await loggaOrder({ orderId: o.id, status: p.status, text: p.text ?? "", kalla: p.kalla, av: p.av, eventKey: p.eventKey, at: p.at, detail: { ...(p.sparning && Object.keys(p.sparning).length ? { sparning: p.sparning } : {}), ...(flytta ? {} : { oandrad: true }) } }, db);
    return { ...grund, status, andrad: flytta };
  });
  if (svar.andrad) {
    const o = await hamtaOrder(svar.id, svar.companyId);
    if (o) {
      await raknaLagret(o, (RANG[o.status] ?? 0) >= 1);
      await mejlaBestallaren(o);
    }
  }
  return { id: svar.id, number: svar.number, status: svar.status, andrad: svar.andrad, ...(svar.dubblett ? { dubblett: true } : {}) };
}
