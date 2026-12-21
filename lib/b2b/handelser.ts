import { type Db, iso, query } from "@/lib/poc/db";
import type { B2bStatus } from "./order";

/**
 * Orderns händelser (`b2b_order_events`): vem som gjorde vad och när, från personalen, beställaren och New Waves
 * orderflöde. `eventKey` är orderflödets id på sitt besked: samma besked två gånger ger ingen ny rad.
 */
export type OrderHandelse = { at: string; status: B2bStatus | "skapad" | "besked"; text: string; kalla: "person" | "flode" | "system"; av?: string };

export async function loggaOrder(e: { orderId: string; status: OrderHandelse["status"]; text?: string; kalla?: OrderHandelse["kalla"]; av?: string | null; eventKey?: string | null; at?: Date; detail?: Record<string, unknown> }, db?: Db): Promise<boolean> {
  const rader = await query(
    `INSERT INTO b2b_order_events (order_id, status, text, kalla, av, event_key, at, detail) VALUES ($1, $2, $3, $4, $5, $6, coalesce($7, now()), $8)
     ON CONFLICT (event_key) DO NOTHING RETURNING id`,
    [e.orderId, e.status, (e.text ?? "").slice(0, 1000), e.kalla ?? "person", e.av ?? null, e.eventKey ?? null, e.at ?? null, JSON.stringify(e.detail ?? {})],
    db,
  );
  return rader.length === 1;
}

/** Orderns händelser, äldst först, med namnet på den som gjorde det. */
export async function orderHandelser(orderId: string, db?: Db): Promise<OrderHandelse[]> {
  const rader = await query<{ at: Date; status: string; text: string; kalla: string; namn: string | null }>(
    `SELECT e.at, e.status, e.text, e.kalla, coalesce(nullif(u.name, ''), u.email) AS namn
     FROM b2b_order_events e LEFT JOIN users u ON u.id = e.av WHERE e.order_id = $1 ORDER BY e.at, e.id`,
    [orderId],
    db,
  );
  return rader.map((r) => ({ at: iso(r.at)!, status: r.status as OrderHandelse["status"], text: r.text, kalla: r.kalla as OrderHandelse["kalla"], ...(r.namn ? { av: r.namn } : {}) }));
}
