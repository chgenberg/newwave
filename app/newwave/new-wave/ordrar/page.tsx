import type { Metadata } from "next";
import Link from "next/link";
import { Punkter, Ruta } from "@/components/newwave/mall/Ruta";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { LineMock } from "@/components/newwave/shop/ProductMock";
import { OrderStep } from "@/components/newwave/shop/QuoteActions";
import { StatusPill } from "@/components/newwave/shop/QuoteParts";
import { nwProduct } from "@/lib/newwave/catalog";
import { colorName } from "@/lib/newwave/colors";
import { METHOD_INFO, placementRows } from "@/lib/newwave/marking";
import { hubLive } from "@/lib/newwave/nwHub";
import { fmtDay, sek, type QuoteStatus } from "@/lib/newwave/reseller";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ordrar · New Waves dashboard" };

const COLUMNS: { status: QuoteStatus; id: string; title: string; action?: { action: "produce" | "deliver"; label: string } }[] = [
  { status: "godkänd", id: "att-starta", title: "Att starta", action: { action: "produce", label: "Starta produktion" } },
  { status: "produktion", id: "produktion", title: "I produktion", action: { action: "deliver", label: "Markera levererad" } },
  { status: "levererad", id: "levererat", title: "Levererat" },
];

const KOLUMNER = "lg:grid-cols-[minmax(0,1fr)_220px_140px_120px_200px]";

export default async function NwOrdrar({ searchParams }: { searchParams: Promise<{ visa?: string }> }) {
  const [{ visa }, live] = await Promise.all([searchParams, hubLive()]);
  const vald = COLUMNS.find((c) => c.id === visa);
  const orders = live.orders.filter((q) => COLUMNS.some((c) => c.status === q.status) && (!vald || q.status === vald.status));
  // Samma ordning som tavlan hade: att starta först, sedan i produktion och levererat.
  orders.sort((a, b) => COLUMNS.findIndex((c) => c.status === a.status) - COLUMNS.findIndex((c) => c.status === b.status));

  return (
    <div className="m-sida">
      <Sidhuvud oga="Produktion" titel="Ordrar" />

      <div className="m-verktyg">
        <nav className="m-filter max-w-full flex-nowrap overflow-x-auto" aria-label="Filtrera ordrar">
          <Link href="/newwave/new-wave/ordrar" aria-current={vald ? undefined : "page"} className="whitespace-nowrap">
            Alla <small>{live.orders.filter((q) => COLUMNS.some((c) => c.status === q.status)).length}</small>
          </Link>
          {COLUMNS.map((c) => (
            <Link key={c.id} href={`/newwave/new-wave/ordrar?visa=${c.id}`} aria-current={vald?.id === c.id ? "page" : undefined} className="whitespace-nowrap">
              {c.title} <small>{live.orders.filter((q) => q.status === c.status).length}</small>
            </Link>
          ))}
        </nav>
      </div>

      <Kort>
        <div className={`m-rad m-th hidden lg:grid ${KOLUMNER}`}>
          <span>Kund</span>
          <span>Produkter</span>
          <span>Belopp</span>
          <span>Status</span>
          <span />
        </div>
        {orders.length ? (
          <ul>
            {orders.map((q, i) => {
              const col = COLUMNS.find((c) => c.status === q.status)!;
              const st = q.lines.reduce((s, l) => s + l.qty, 0);
              const metoder = [...new Set(q.lines.flatMap((l) => [l.design, ...(l.design.extra ?? [])].map((d) => METHOD_INFO[d.method].label)))].join(", ");
              return (
                <li key={q.id} className={`m-rad grid-cols-[minmax(0,1fr)] gap-y-3 py-4 ${i === 0 ? "max-lg:border-t-0" : ""} ${KOLUMNER}`}>
                  <div className="flex min-w-0 items-center gap-3">
                    {q.lines[0]?.logo ? (
                      <span className="m-bild grid-rows-1 h-11 w-11 shrink-0 p-1.5 shadow-[inset_0_0_0_1px_var(--m-line)]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={q.lines[0].logo} alt="" />
                      </span>
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{q.company.name}</div>
                      <div className="m-dam truncate">
                        {q.id} · via {q.reseller}
                      </div>
                    </div>
                    <span className="lg:hidden">
                      <StatusPill status={q.status} label={col.title} />
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex gap-1.5">
                      {q.lines.slice(0, 4).map((l, j) => (
                        <LineMock key={j} line={l} className="h-12 w-12 rounded-[var(--m-r-sm)]" />
                      ))}
                    </div>
                    <div className="m-dam mt-1.5 truncate text-[12.5px]">
                      {st} st · {metoder}
                    </div>
                  </div>
                  <div className="text-[13.5px]">
                    <div className="m-num whitespace-nowrap font-semibold">{sek(q.costSek)}</div>
                    {q.needBy ? (
                      <div className="m-dam whitespace-nowrap">
                        {q.status === "levererad" ? "önskat" : "leverans"} {fmtDay(q.needBy)}
                      </div>
                    ) : null}
                  </div>
                  <span className="hidden lg:block">
                    <StatusPill status={q.status} label={col.title} />
                  </span>
                  <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                    {col.action ? <OrderStep id={q.id} action={col.action.action} label={col.action.label} dark={q.status === "godkänd"} /> : null}
                    <Ruta knapp={{ label: <Punkter />, className: "m-rund", aria: `Tryckunderlag för ${q.company.name}` }} titel="Tryckunderlag" bred>
                      <p className="m-dam -mt-4 mb-5">
                        {q.company.name} · {q.id}
                      </p>
                      <ul className="grid gap-[14px]">
                        {q.lines.map((l, j) => {
                          const p = nwProduct(l.productId);
                          if (!p) return null;
                          return (
                            <li key={j} className="m-kort p-5">
                              <p className="font-semibold">
                                {l.name} · {colorName(l.color)} · {l.qty} st
                              </p>
                              <dl className="m-uppgifter mt-3">
                                {placementRows(p, l.design).map((r) => (
                                  <div key={r.label}>
                                    <dt>{r.label}</dt>
                                    <dd className="text-[14px]">
                                      {r.zone}, {r.method.toLowerCase()}, {r.colors}, {r.size}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                              {l.proofs?.length ? (
                                <div className="mt-3 flex flex-wrap gap-2">
                                  {l.proofs.map((pr) => (
                                    <a key={pr.image} href={pr.image} target="_blank" rel="noreferrer" title={pr.label} className="m-bild grid-rows-1 h-16 w-16 p-1 shadow-[inset_0_0_0_1px_var(--m-line)]">
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img src={pr.image} alt={pr.label} />
                                    </a>
                                  ))}
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </Ruta>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-tomt">Inget här.</p>
        )}
      </Kort>
    </div>
  );
}
