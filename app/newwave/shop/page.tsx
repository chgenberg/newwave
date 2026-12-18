import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { idag, Nyckeltal, RundPil } from "@/components/newwave/shop/MallDelar";
import { StatusPill } from "@/components/newwave/shop/QuoteParts";
import { BUILDER_STEPS, fmtDay, fmtWhen, ordersSince, sek, stepsDone } from "@/lib/newwave/reseller";
import { CURRENT_RESELLER, getReseller, quotesFor } from "@/lib/newwave/shopState";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Återförsäljarens dashboard" };

export default async function ResellerHome() {
  const [reseller, quotes] = await Promise.all([getReseller(CURRENT_RESELLER), quotesFor(CURRENT_RESELLER)]);
  if (!reseller) return null;
  const fresh = quotes.filter((q) => q.status === "ny");
  const out = quotes.filter((q) => q.status === "skickad");
  const atNw = quotes.filter((q) => q.status === "godkänd" || q.status === "produktion");
  const sold = ordersSince(quotes, 30);
  const revenue = sold.reduce((s, q) => s + q.totalSek, 0);
  const margin = sold.reduce((s, q) => s + q.totalSek - q.costSek, 0);
  const done = stepsDone(reseller);
  const live = reseller.status === "publicerad";
  const todo = (fresh.length ? fresh : out).slice(0, 6);
  const events = quotes
    .flatMap((q) => q.events.map((e) => ({ ...e, quote: q })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8);

  const titel = !live ? (
    <>
      Butiken är <em>inte publicerad än.</em>
    </>
  ) : fresh.length ? (
    <>
      {fresh.length} {fresh.length === 1 ? "förfrågan" : "förfrågningar"} <em>väntar på er.</em>
    </>
  ) : (
    <>
      Butiken är <em>öppen.</em>
    </>
  );

  return (
    <div className="m-sida">
      <Sidhuvud oga={idag()} titel={titel} />

      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Nyckeltal stor oga="Sålt 30 dagar" varde={sek(revenue)} href="/newwave/shop/ordrar" under={<span className="m-marke m-gron">Marginal {sek(margin)}</span>} className="min-h-[210px]" />

        <Kort rubrik="Att göra" slut={fresh.length ? <span className="m-antal">{fresh.length}</span> : null}>
          {todo.length ? (
            <ul>
              {todo.map((q) => (
                <li key={q.id}>
                  <Link href={`/newwave/shop/offerter/${q.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px] py-3">
                    <span className="flex min-w-0 items-center gap-3">
                      {q.status === "ny" ? <span className="m-prick" aria-label="Ny" /> : null}
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{q.company.name}</span>
                        <span className="m-dam block truncate">
                          {q.id} · {q.lines.reduce((s, l) => s + l.qty, 0)} st · {q.needBy ? `behövs ${fmtDay(q.needBy)}` : fmtDay(q.createdAt)}
                        </span>
                      </span>
                    </span>
                    <span className="hidden items-center gap-3 sm:flex">
                      <span className="m-num text-[14px] font-semibold">{sek(q.totalSek)}</span>
                      {q.status === "ny" ? null : <StatusPill status={q.status} direct={q.direct} />}
                    </span>
                    <RundPil />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-tomt">Inga nya förfrågningar.</p>
          )}
        </Kort>
      </div>

      <div className="grid grid-cols-2 gap-[14px] sm:grid-cols-3">
        <Nyckeltal oga="Nya förfrågningar" varde={String(fresh.length)} href="/newwave/shop/offerter" />
        <Nyckeltal oga="Offerter ute" varde={out.length ? sek(out.reduce((s, q) => s + q.totalSek, 0)) : "0"} href="/newwave/shop/offerter" />
        <Nyckeltal oga="Hos New Wave" varde={String(atNw.length)} href="/newwave/shop/ordrar" className="col-span-2 sm:col-span-1" />
      </div>

      <section className="m-kort flex flex-col items-start gap-x-6 gap-y-5 p-6 sm:flex-row sm:items-center">
        <div className="w-full min-w-0 sm:flex-1">
          <div className="flex items-center gap-3">
            <p className="m-oga">Butiken</p>
            <span className={`m-marke ${live ? "m-gron" : "m-gul"}`}>{live ? "Live" : "Utkast"}</span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
            {reseller.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={reseller.logo} alt={reseller.texts.shopName || reseller.name} className="h-8 w-auto max-w-[220px] object-contain object-left" />
            ) : (
              <p className="m-rubrik2 text-[20px]">{reseller.texts.shopName || reseller.name}</p>
            )}
            {live ? (
              <p className="m-dam">
                {reseller.products.length} produkter · påslag {reseller.markup} % · uppdaterad {fmtDay(reseller.updatedAt)}
              </p>
            ) : (
              <ol className="grid w-full max-w-[420px] grid-cols-4 gap-1.5" aria-label="Butiksbyggaren">
                {BUILDER_STEPS.map((s) => (
                  <li key={s.id} className="min-w-0">
                    <span className={`block h-1.5 rounded-full ${done[s.id] ? "bg-[var(--m-accent)]" : "bg-[var(--m-line)]"}`} />
                    <span className="m-dam mt-1.5 block truncate text-[12px]">{s.label}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
        <Link href="/newwave/shop/butiken/redigera" className="m-knapp">
          {live ? "Redigera butiken" : "Fortsätt bygga"}
        </Link>
      </section>

      <Kort rubrik="Senaste händelser">
        {events.length ? (
          <ul>
            {events.map((e) => (
              <li key={`${e.quote.id}-${e.at}`}>
                <Link href={`/newwave/shop/offerter/${e.quote.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] py-3 sm:grid-cols-[96px_minmax(0,1fr)_36px]">
                  <span className="m-dam hidden text-[13px] sm:block">{fmtWhen(e.at)}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[14px]">
                      <span className="font-semibold">{e.who}</span> · {e.text}
                    </span>
                    <span className="m-dam block truncate text-[13px]">
                      <span className="sm:hidden">{fmtWhen(e.at)} · </span>
                      {e.quote.company.name} · {e.quote.id}
                    </span>
                  </span>
                  <RundPil />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Inget har hänt än.</p>
        )}
      </Kort>
    </div>
  );
}
