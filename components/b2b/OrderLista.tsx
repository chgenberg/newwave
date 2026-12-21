import Link from "next/link";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import { nettoText } from "@/lib/b2b/belopp";
import { B2B_STATUS_NAMN, type B2bOrder } from "@/lib/b2b/order";
import { STATUS_MARKE } from "./OrderVy";

const dag = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });

/** Beställningarna i ett kort: numret, klubben (och kunden), läget, dagen och beloppet; ett klick öppnar ordern. */
export function OrderLista({ ordrar, bas, tomt, priser = true }: { ordrar: B2bOrder[]; bas: string; tomt: string; priser?: boolean }) {
  return (
    <Kort>
      <div className="m-rad m-th hidden grid-cols-[110px_minmax(0,1fr)_130px_90px_110px_36px] md:grid">
        <span>Order</span>
        <span>Klubb</span>
        <span>Läge</span>
        <span>Dag</span>
        <span className="text-right">{priser ? "Netto" : "Antal"}</span>
        <span />
      </div>
      {ordrar.length ? (
        <ul>
          {ordrar.map((o) => (
            <li key={o.id}>
              <Link href={`${bas}/${o.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px] gap-y-1 md:grid-cols-[110px_minmax(0,1fr)_130px_90px_110px_36px]">
                <span className="font-semibold">{o.number}</span>
                <span className="col-start-1 row-start-2 min-w-0 truncate md:col-start-auto md:row-start-auto">
                  {o.clubName}
                  {o.kund && o.kund !== o.clubName ? <span className="m-dam"> · {o.kund}</span> : null}
                </span>
                <span className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto">
                  <span className={`m-marke ${STATUS_MARKE[o.status]}`}>{B2B_STATUS_NAMN[o.status]}</span>
                </span>
                <span className="m-dam hidden md:block">{dag(o.createdAt)}</span>
                <span className="col-start-2 row-start-2 text-right font-semibold md:col-start-auto md:row-start-auto">{priser ? nettoText(o.netto, o.prisSaknas) : `${o.rader.reduce((n, r) => n + r.qty, 0)} st`}</span>
                <span className="m-rund col-start-3 row-span-2 row-start-1 md:col-start-auto md:row-span-1 md:row-start-auto" aria-hidden>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-tomt">{tomt}</p>
      )}
    </Kort>
  );
}
