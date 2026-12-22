import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { RundPil } from "@/components/newwave/shop/MallDelar";
import { StatusPill } from "@/components/newwave/shop/QuoteParts";
import { fmtDay, isOrder, sek, type Quote } from "@/lib/newwave/reseller";
import { CURRENT_RESELLER, quotesFor } from "@/lib/newwave/shopState";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Offerter · Återförsäljarens dashboard" };

const VIEWS = [
  { id: "aktiva", label: "Att hantera", test: (q: Quote) => q.status === "ny" || q.status === "skickad" },
  { id: "nya", label: "Nya", test: (q: Quote) => q.status === "ny" },
  { id: "skickade", label: "Skickade", test: (q: Quote) => q.status === "skickad" },
  { id: "avslutade", label: "Avslutade", test: (q: Quote) => isOrder(q) || q.status === "nekad" },
] as const;

const KOLUMNER = "md:grid-cols-[92px_minmax(0,1fr)_110px_130px_120px_36px]";

export default async function Offerter({ searchParams }: { searchParams: Promise<{ visa?: string }> }) {
  const { visa } = await searchParams;
  const view = VIEWS.find((v) => v.id === visa) ?? VIEWS[0];
  const all = await quotesFor(CURRENT_RESELLER);
  const list = all.filter(view.test);

  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel="Offerter" />

      <div className="m-verktyg">
        <nav className="m-filter max-w-full flex-nowrap overflow-x-auto" aria-label="Filtrera offerter">
          {VIEWS.map((v) => (
            <Link key={v.id} href={`/newwave/shop/offerter?visa=${v.id}`} aria-current={v.id === view.id ? "page" : undefined} className="whitespace-nowrap">
              {v.label} <small>{all.filter(v.test).length}</small>
            </Link>
          ))}
        </nav>
      </div>

      <Kort>
        <div className={`m-rad m-th hidden md:grid ${KOLUMNER}`}>
          <span>Offert</span>
          <span>Kund</span>
          <span>Behövs</span>
          <span>Status</span>
          <span className="text-right">Belopp</span>
          <span />
        </div>
        {list.length ? (
          <ul>
            {list.map((q, i) => (
              <li key={q.id}>
                <Link href={`/newwave/shop/offerter/${q.id}`} className={`m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] py-3 ${i === 0 ? "max-md:border-t-0" : ""} ${KOLUMNER}`}>
                  <span className="m-dam hidden font-mono text-[12.5px] md:block">{q.id}</span>
                  <span className="flex min-w-0 items-center gap-3">
                    {q.lines[0]?.logo ? (
                      <span className="m-bild hidden grid-rows-1 h-10 w-10 shrink-0 p-1 shadow-[inset_0_0_0_1px_var(--m-line)] sm:grid">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={q.lines[0].logo} alt="" />
                      </span>
                    ) : null}
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{q.company.name}</span>
                      <span className="m-dam block truncate">
                        <span className="md:hidden">{q.id} · </span>
                        {q.lines.length} {q.lines.length === 1 ? "produkt" : "produkter"}, {q.lines.reduce((s, l) => s + l.qty, 0)} st · {fmtDay(q.createdAt)}
                      </span>
                      <span className="mt-1.5 flex items-center gap-3 md:hidden">
                        <StatusPill status={q.status} direct={q.direct} />
                        <span className="m-num text-[14px] font-semibold">{sek(q.totalSek)}</span>
                      </span>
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
          <p className="m-tomt">Inget här just nu.</p>
        )}
      </Kort>
    </div>
  );
}
