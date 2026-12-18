import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Nyckeltal, RundPil } from "@/components/newwave/shop/MallDelar";
import { StatusPill } from "@/components/newwave/shop/QuoteParts";
import { fmtDay, isOrder, sek } from "@/lib/newwave/reseller";
import { CURRENT_RESELLER, quotesFor } from "@/lib/newwave/shopState";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ordrar · Återförsäljarens dashboard" };

const KOLUMNER = "md:grid-cols-[92px_minmax(0,1fr)_110px_130px_120px_36px]";

export default async function Ordrar() {
  const orders = (await quotesFor(CURRENT_RESELLER)).filter(isOrder);
  const open = orders.filter((q) => q.status !== "levererad");
  const total = orders.reduce((s, q) => s + q.totalSek, 0);
  const margin = orders.reduce((s, q) => s + q.totalSek - q.costSek, 0);

  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel="Ordrar" />

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-3">
        <Nyckeltal oga="Pågående" varde={String(open.length)} className="col-span-2 lg:col-span-1" />
        <Nyckeltal oga="Ordervärde" varde={sek(total)} />
        <Nyckeltal oga="Er marginal" varde={sek(margin)} />
      </div>

      <Kort rubrik="Ordrar" slut={orders.length ? <span className="m-antal">{orders.length}</span> : null}>
        <div className={`m-rad m-th hidden md:grid ${KOLUMNER}`}>
          <span>Order</span>
          <span>Kund</span>
          <span>Leverans</span>
          <span>Status</span>
          <span className="text-right">Belopp</span>
          <span />
        </div>
        {orders.length ? (
          <ul>
            {orders.map((q) => (
              <li key={q.id}>
                <Link href={`/newwave/shop/offerter/${q.id}`} className={`m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] py-3 ${KOLUMNER}`}>
                  <span className="m-dam hidden font-mono text-[12.5px] md:block">{q.id}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{q.company.name}</span>
                    <span className="m-dam block truncate">
                      <span className="md:hidden">{q.id} · </span>
                      {[`${q.lines.reduce((s, l) => s + l.qty, 0)} st`, q.direct ? "beställd direkt i butiken" : ""].filter(Boolean).join(" · ")}
                      <span className="md:hidden">{q.needBy ? ` · leverans ${fmtDay(q.needBy)}` : ""}</span>
                    </span>
                    <span className="mt-1.5 flex items-center gap-3 md:hidden">
                      <StatusPill status={q.status} direct={q.direct} />
                      <span className="m-num text-[14px] font-semibold">{sek(q.totalSek)}</span>
                    </span>
                  </span>
                  <span className="m-dam hidden md:block">{q.needBy ? fmtDay(q.needBy) : "–"}</span>
                  <span className="hidden md:block">
                    <StatusPill status={q.status} direct={q.direct} />
                  </span>
                  <span className="m-num hidden text-right font-semibold md:block">{sek(q.totalSek)}</span>
                  <RundPil />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Inga ordrar än.</p>
        )}
      </Kort>
    </div>
  );
}
