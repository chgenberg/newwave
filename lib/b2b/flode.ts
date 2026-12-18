import { query } from "@/lib/poc/db";
import { type B2bOrder, hamtaOrder } from "./order";

/**
 * Bekräftade bulk- och B2B-ordrar till New Waves orderflöde (krav 11.4, 15.5). Adressen och nyckeln sätts i miljön
 * (`NWG_B2B_URL`, `NWG_B2B_KEY`) när New Wave har lämnat sitt gränssnitt; tills dess står ordrarna kvar som
 * "bekraftad" och syns för personalen. Ordernumret skickas som Idempotency-Key, så att en order aldrig blir två.
 *
 * Svaret: 2xx = mottagen ("skickad", med orderflödets referens om den finns); 4xx = nekad ("avvikelse", med texten);
 * nät- och serverfel = nytt försök vid nästa körning.
 */

export type FlodeOrder = {
  number: string;
  company: string;
  club: { id: string; name: string };
  channel: string;
  recipient: B2bOrder["leverans"];
  reference: string | null;
  note: string | null;
  lines: { sku: string; title: string; size: string | null; qty: number; unitPriceSek: number | null; clubProductId: string }[];
  totals: { netSek: number; currency: "SEK"; pricesPending: boolean };
  createdAt: string;
};

/** Ordern i det format vi föreslår New Wave (tills deras format är bestämt). */
export const tillFlodet = (o: B2bOrder): FlodeOrder => ({
  number: o.number,
  company: o.companyId,
  club: { id: o.clubId, name: o.clubName },
  channel: o.kanal,
  recipient: o.leverans,
  reference: o.referens ?? null,
  note: o.notering ?? null,
  lines: o.rader.map((r) => ({ sku: r.sku, title: r.title, size: r.size, qty: r.qty, unitPriceSek: r.pris, clubProductId: r.clubProductId })),
  totals: { netSek: o.netto, currency: "SEK", pricesPending: o.prisSaknas },
  createdAt: o.createdAt,
});

export const flodetInstallt = () => Boolean(process.env.NWG_B2B_URL && process.env.NWG_B2B_KEY);

export type Skickat = { status: "skickad" | "avvikelse" | "vantar"; text?: string };

/** Skickar en bekräftad order. Utan inställt orderflöde väntar den. */
export async function skickaOrder(id: string, companyId: string, fetcher: typeof fetch = fetch): Promise<Skickat> {
  const o = await hamtaOrder(id, companyId);
  if (!o || o.status !== "bekraftad") return { status: "vantar", text: "Ordern är inte bekräftad." };
  if (!flodetInstallt()) return { status: "vantar", text: "Orderflödet är inte kopplat än." };
  await query("UPDATE b2b_orders SET forsok = forsok + 1, updated_at = now() WHERE id = $1", [id]);
  try {
    const res = await fetcher(process.env.NWG_B2B_URL!, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.NWG_B2B_KEY}`, "Idempotency-Key": o.number },
      body: JSON.stringify(tillFlodet(o)),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text().catch(() => "");
    if (res.ok) {
      const ref = (() => {
        try {
          const j = JSON.parse(text) as { reference?: unknown; orderId?: unknown };
          return typeof j.reference === "string" ? j.reference : typeof j.orderId === "string" ? j.orderId : null;
        } catch {
          return null;
        }
      })();
      await query("UPDATE b2b_orders SET status = 'skickad', skickad_at = now(), extern_ref = $2, avvikelse = NULL, updated_at = now() WHERE id = $1", [id, ref]);
      return { status: "skickad" };
    }
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
      const varfor = `Orderflödet sa nej (${res.status}): ${text.slice(0, 300)}`;
      await query("UPDATE b2b_orders SET status = 'avvikelse', avvikelse = $2, updated_at = now() WHERE id = $1", [id, varfor]);
      return { status: "avvikelse", text: varfor };
    }
    return { status: "vantar", text: `Orderflödet svarade ${res.status}; nytt försök vid nästa körning.` };
  } catch (e) {
    return { status: "vantar", text: `Orderflödet gick inte att nå: ${e instanceof Error ? e.message : e}` };
  }
}

/** Skickar alla bekräftade ordrar som väntar (för schemat). */
export async function korFlodet(fetcher: typeof fetch = fetch): Promise<{ skickade: number; avvikelser: number; vantar: number }> {
  const ut = { skickade: 0, avvikelser: 0, vantar: 0 };
  if (!flodetInstallt()) return ut;
  const vantande = await query<{ id: string; company_id: string }>("SELECT id, company_id FROM b2b_orders WHERE status = 'bekraftad' ORDER BY bekraftad_at LIMIT 100");
  for (const o of vantande) {
    const r = await skickaOrder(o.id, o.company_id, fetcher);
    if (r.status === "skickad") ut.skickade++;
    else if (r.status === "avvikelse") ut.avvikelser++;
    else ut.vantar++;
  }
  return ut;
}
