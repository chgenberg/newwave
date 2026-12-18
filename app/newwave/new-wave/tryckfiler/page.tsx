/* eslint-disable @next/next/no-img-element */
import type { Metadata } from "next";
import Link from "next/link";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Nyckeltal, RundPil } from "@/components/newwave/shop/MallDelar";
import { deliveryStats, fileUrl, listDeliveries } from "@/lib/newwave/hubDelivery";
import { fmtBytes, FORMATS } from "@/lib/newwave/hubFormats";
import { fmtWhen } from "@/lib/newwave/reseller";
import { getApproval } from "@/lib/newwave/store";
import { ASA_IF } from "@/lib/newwave/club";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = { title: "Tryckfiler från hubben" };

const KOLUMNER = "lg:grid-cols-[minmax(0,1fr)_260px_170px_36px]";

export default async function HubFilesPage() {
  const [deliveries, cup] = await Promise.all([listDeliveries(), getApproval(ASA_IF.id, "a3")]);
  const all = deliveries.map((d) => ({ d, s: deliveryStats(d) }));
  const totals = {
    deliveries: all.length,
    jobs: all.reduce((n, x) => n + x.d.jobs.length, 0),
    files: all.reduce((n, x) => n + x.s.files, 0),
    bytes: all.reduce((n, x) => n + x.s.bytes, 0),
  };

  return (
    <div className="m-sida">
      <Sidhuvud oga="Produktion" titel="Tryckfiler">
        <Ruta knapp={{ label: "Filformat", className: "m-knapp-tyst" }} titel="Filformat per metod" bred>
          <ul className="grid gap-[14px]">
            {FORMATS.map((f) => (
              <li key={f.method} className="m-kort p-5">
                <p className="font-semibold">{f.label}</p>
                <p className="mt-1 font-mono text-[12.5px] text-[var(--m-muted)]">{f.files}</p>
                <ul className="m-dam mt-3 grid gap-1">
                  {f.rules.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Ruta>
      </Sidhuvud>

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
        <Nyckeltal oga="Leveranser" varde={String(totals.deliveries)} />
        <Nyckeltal oga="Tryckjobb" varde={String(totals.jobs)} />
        <Nyckeltal oga="Filer" varde={String(totals.files)} />
        <Nyckeltal oga="Totalt" varde={fmtBytes(totals.bytes)} />
      </div>

      {cup?.status === "väntar" ? (
        <section className="m-kort flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <span className="m-marke m-orange">Väntar</span>
            <p className="mt-2 font-semibold">
              {cup.title} väntar hos {ASA_IF.name}
            </p>
          </div>
          <Link href={`/newwave/klubb/godkann/${cup.id}`} className="m-knapp shrink-0 self-start sm:self-auto">
            Öppna hos klubben
          </Link>
        </section>
      ) : null}

      <Kort rubrik="Leveranser" slut={<span className="m-antal">{all.length}</span>}>
        <div className={`m-rad m-th hidden lg:grid ${KOLUMNER}`}>
          <span>Leverans</span>
          <span>Produkter</span>
          <span>Skickad</span>
          <span />
        </div>
        {all.length ? (
          <ul>
            {all.map(({ d, s }) => (
              <li key={d.id}>
                <Link href={`/newwave/new-wave/tryckfiler/${d.id}`} className={`m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] gap-y-3 py-4 ${KOLUMNER}`}>
                  <div className="min-w-0">
                    <p className="font-semibold [overflow-wrap:anywhere]">{d.title}</p>
                    <div className="m-dam truncate">
                      {d.club} · {d.occasion}
                      {d.from ? ` · från ${d.from}` : ""}
                    </div>
                    <p className="mt-2 flex flex-wrap gap-1.5">
                      {s.methods.map((m) => (
                        <span key={m} className="m-marke">
                          {m}
                        </span>
                      ))}
                      <span className="m-marke m-gul">Byggt av demot</span>
                    </p>
                  </div>
                  <span className="col-start-2 row-start-1 self-start lg:col-start-4 lg:self-center">
                    <RundPil />
                  </span>
                  <div className="col-span-2 flex min-w-0 gap-1.5 overflow-hidden lg:col-span-1 lg:col-start-2 lg:row-start-1">
                    {d.jobs.slice(0, 5).map((j) => (
                      <span key={j.key} className="m-bild h-12 w-12 shrink-0 p-0.5 shadow-[inset_0_0_0_1px_var(--m-line)]">
                        <img src={j.mockup || fileUrl(j.key, j.preview)} alt={j.product} loading="lazy" />
                      </span>
                    ))}
                  </div>
                  <div className="col-span-2 text-[13.5px] lg:col-span-1 lg:col-start-3 lg:row-start-1">
                    <p>{fmtWhen(d.sentAt)}</p>
                    <p className="m-dam text-[13px]">
                      {s.products} produkter · {s.files} filer · {fmtBytes(s.bytes)}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Inga leveranser än.</p>
        )}
      </Kort>
    </div>
  );
}
