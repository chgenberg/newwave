import { namnfil } from "@/lib/namn/filer";
import { stickpaketet } from "./namn";
import { query, tx } from "@/lib/poc/db";
import { mejlaBestallaren } from "./besked";
import { loggaOrder } from "./handelser";
import { raknaLagret } from "./lager";
import { type B2bOrder, hamtaOrder } from "./order";
import { baraEgna } from "./plagg";

/**
 * Bekräftade bulk- och B2B-ordrar till New Waves orderflöde (krav 11.4, 15.5). Adressen och nyckeln sätts i miljön
 * (`NWG_B2B_URL`, `NWG_B2B_KEY`) när New Wave har lämnat sitt gränssnitt; tills dess står ordrarna kvar som
 * "bekraftad" och syns för personalen, som också kan sätta läget för hand. Ordernumret skickas som Idempotency-Key, så
 * att en order aldrig blir två; en order som nekats och rättats får sin revision på slutet ("B-100001-r2").
 *
 * Bolagets egna produkter (lib/egna) finns inte hos New Wave och skickas aldrig dit: deras rader lämnas ute ur ordern, och
 * en order med bara egna produkter går inte till orderflödet. Personalen hämtar produktionsfilerna i ordern, lämnar dem
 * till den som tillverkar och sätter läget för hand.
 *
 * Svaret: 2xx = mottagen ("skickad", med orderflödets referens om den finns); 4xx = nekad ("avvikelse", med texten);
 * nät- och serverfel = nytt försök vid nästa körning. Lägena efter det kommer till /api/v1/b2b/status (lib/b2b/status.ts).
 */

export type FlodeOrder = {
  number: string;
  revision: number;
  company: string;
  club: { id: string; name: string };
  customer: { id: string; name: string | null } | null;
  channel: string;
  recipient: B2bOrder["leverans"];
  reference: string | null;
  note: string | null;
  lines: {
    /** `sku` är artikeln hos oss; `product.sku` New Waves artikelnummer med färg och storlek. */
    sku: string;
    title: string;
    size: string | null;
    qty: number;
    /** Så många som inte fanns i lager när ordern bekräftades, och som beställaren har godtagit att vänta på. */
    backorderQty: number;
    unitPriceSek: number | null;
    clubProductId: string;
    product: { number: string | null; sku: string | null; styleReference: string | null; styleId: string | null };
    color: { code: string | null; name: string; hex: string | null } | null;
    print: { designId: string; design: string; version: number | null; texts: string | null; area: string | null; method: string | null; widthCm: number | null; heightCm: number | null; file: string | null; fileSha256: string | null } | null;
    /** Namnet och numret på plaggen på raden, med en tryckfil per yta (zip-filen på ordern). Saknas på rader utan. */
    personalization?: { name: string | null; number: string | null; files: string[] };
  }[];
  totals: { netSek: number; currency: "SEK"; pricesPending: boolean };
  /** Så många av orderns rader som är bolagets egna produkter och därför inte är med i `lines` och `totals`. */
  ownProductLines?: number;
  createdAt: string;
};

/** Radens plats bland raderna med namn: tryckfilernas nummer. */
const namnplats = (o: B2bOrder, rad: B2bOrder["rader"][number]) => o.rader.slice(0, o.rader.indexOf(rad)).filter((r) => r.personlig).length;

/** Ordern i det format vi föreslår New Wave (tills deras format är bestämt), utan raderna med egna produkter. */
export function tillFlodet(o: B2bOrder): FlodeOrder {
  const rader = o.rader.filter((r) => !r.plagg.egen);
  const egna = o.rader.length - rader.length;
  const totals = egna ? { netSek: Math.round(rader.reduce((s, r) => s + (r.pris ?? 0) * r.qty, 0) * 100) / 100, pricesPending: rader.some((r) => r.pris === null) } : { netSek: o.netto, pricesPending: o.prisSaknas };
  return {
    number: o.number,
    revision: o.revision,
    company: o.companyId,
    club: { id: o.clubId, name: o.clubName },
    customer: o.kundId ? { id: o.kundId, name: o.kund ?? null } : null,
    channel: o.kanal,
    recipient: o.leverans,
    reference: o.referens ?? null,
    note: o.notering ?? null,
    lines: rader.map((r) => {
      const { farg, nw, tryck } = r.plagg;
      return {
        sku: r.sku,
        title: r.title,
        size: r.size,
        qty: r.qty,
        backorderQty: r.saknas,
        unitPriceSek: r.pris,
        clubProductId: r.clubProductId,
        product: { number: nw?.nr ?? null, sku: nw?.sku ?? null, styleReference: nw?.referens ?? null, styleId: nw?.stil ?? null },
        color: farg ? { code: farg.kod ?? null, name: farg.namn, hex: farg.hex ?? null } : null,
        print: tryck
          ? { designId: tryck.designId, design: tryck.design, version: tryck.version ?? null, texts: tryck.texter ?? null, area: tryck.yta ?? null, method: tryck.metod ?? null, widthCm: tryck.breddCm ?? tryck.storlekCm ?? null, heightCm: tryck.hojdCm ?? null, file: tryck.fil ?? null, fileSha256: tryck.sha256 ?? null }
          : null,
        ...(r.personlig ? { personalization: { name: r.personlig.namn || null, number: r.personlig.nummer ?? null, ...(r.personlig.text ? { text: r.personlig.text } : {}), files: tryck?.metod === "Stickat" ? [stickpaketet(namnplats(o, r), r.personlig)] : (r.personlig.tryck ?? []).filter((t) => t.delar.some((d) => (d.vad === "namn" ? r.personlig!.namn : r.personlig!.nummer))).map((t) => namnfil(namnplats(o, r), { size: r.size, personlig: r.personlig! }, t.yta)) } } : {}),
      };
    }),
    totals: { netSek: totals.netSek, currency: "SEK", pricesPending: totals.pricesPending },
    ...(egna ? { ownProductLines: egna } : {}),
    createdAt: o.createdAt,
  };
}

export const flodetInstallt = () => Boolean(process.env.NWG_B2B_URL && process.env.NWG_B2B_KEY);
export const sandningsnyckel = (o: Pick<B2bOrder, "number" | "revision">) => (o.revision > 1 ? `${o.number}-r${o.revision}` : o.number);

export type Skickat = { status: "skickad" | "avvikelse" | "vantar"; text?: string };

/** Skickar en bekräftad order. Utan inställt orderflöde väntar den. */
export async function skickaOrder(id: string, companyId: string, fetcher: typeof fetch = fetch, av?: string): Promise<Skickat> {
  const o = await hamtaOrder(id, companyId);
  if (!o || o.status !== "bekraftad") return { status: "vantar", text: "Ordern är inte bekräftad." };
  if (baraEgna(o)) return { status: "vantar", text: "Ordern har bara egna produkter och skickas inte till New Wave. Ändra läget när den är lämnad till produktion." };
  if (!flodetInstallt()) return { status: "vantar", text: "Orderflödet är inte kopplat än." };
  await query("UPDATE b2b_orders SET forsok = forsok + 1, updated_at = now() WHERE id = $1", [id]);
  try {
    const res = await fetcher(process.env.NWG_B2B_URL!, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.NWG_B2B_KEY}`, "Idempotency-Key": sandningsnyckel(o) },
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
      // Bara om ordern fortfarande väntar: den kan ha avbrutits, eller redan fått ett besked, medan anropet pågick.
      const andrad = await tx(async (db) => {
        const r = await query("UPDATE b2b_orders SET status = 'skickad', skickad_at = now(), extern_ref = $2, avvikelse = NULL, updated_at = now() WHERE id = $1 AND status = 'bekraftad' RETURNING id", [id, ref], db);
        if (r.length) await loggaOrder({ orderId: id, status: "skickad", text: ref ?? "", kalla: av ? "person" : "system", av }, db);
        return r.length === 1;
      });
      if (andrad) {
        await raknaLagret(o, true, true);
        await mejlaBestallaren({ ...o, status: "skickad" });
      }
      return { status: "skickad" };
    }
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
      const varfor = `Orderflödet sa nej (${res.status}): ${text.slice(0, 300)}`;
      const nekad = await tx(async (db) => {
        const r = await query("UPDATE b2b_orders SET status = 'avvikelse', avvikelse = $2, updated_at = now() WHERE id = $1 AND status = 'bekraftad' RETURNING id", [id, varfor], db);
        if (r.length) await loggaOrder({ orderId: id, status: "avvikelse", text: varfor, kalla: "flode" }, db);
        return r.length === 1;
      });
      if (nekad) await raknaLagret(o, false);
      return { status: "avvikelse", text: varfor };
    }
    return { status: "vantar", text: `Orderflödet svarade ${res.status}; nytt försök vid nästa körning.` };
  } catch (e) {
    console.error("b2b/flode", id, e instanceof Error ? e.message : e);
    return { status: "vantar", text: "Orderflödet gick inte att nå; nytt försök vid nästa körning." };
  }
}

/** Skickar alla bekräftade ordrar som väntar (för schemat), utom dem som bara har egna produkter: de väntar inte på New Wave. */
export async function korFlodet(fetcher: typeof fetch = fetch): Promise<{ skickade: number; avvikelser: number; vantar: number }> {
  const ut = { skickade: 0, avvikelser: 0, vantar: 0 };
  if (!flodetInstallt()) return ut;
  const vantande = await query<{ id: string; company_id: string }>(`SELECT id, company_id FROM b2b_orders o WHERE status = 'bekraftad' AND EXISTS (SELECT 1 FROM b2b_order_lines l WHERE l.order_id = o.id AND NOT (l.plagg ? 'egen')) ORDER BY bekraftad_at LIMIT 100`);
  for (const o of vantande) {
    const r = await skickaOrder(o.id, o.company_id, fetcher);
    if (r.status === "skickad") ut.skickade++;
    else if (r.status === "avvikelse") ut.avvikelser++;
    else ut.vantar++;
  }
  return ut;
}
