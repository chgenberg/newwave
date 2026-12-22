import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { CopyLink, LiveRefresh, SendQuote } from "@/components/newwave/shop/QuoteActions";
import { QuoteFlow, QuoteLines, StatusPill, Timeline } from "@/components/newwave/shop/QuoteParts";
import { quoteLinks } from "@/lib/newwave/quoteDoc";
import { canEdit, fmtDay, fmtWhen, shopUrl } from "@/lib/newwave/reseller";
import { CURRENT_RESELLER, getReseller, quotesFor } from "@/lib/newwave/shopState";
import { workspaceId } from "@/lib/newwave/workspace";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: `Offert ${(await params).id} · Återförsäljarens dashboard` };
}

export default async function OffertDetalj({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [reseller, quotes] = await Promise.all([getReseller(CURRENT_RESELLER), quotesFor(CURRENT_RESELLER)]);
  const quote = quotes.find((q) => q.id === id);
  if (!reseller || !quote) notFound();
  const link = `${shopUrl(reseller)}/offert/${quote.token}`;
  const links = quoteLinks(reseller, quote.token, await workspaceId());
  const order = quote.status === "godkänd" || quote.status === "produktion" || quote.status === "levererad";

  return (
    <div className="m-sida">
      <Sidhuvud
        oga="Försäljning"
        titel={
          <span className="flex items-center gap-4">
            {quote.lines[0]?.logo ? (
              <span className="m-bild grid-rows-1 h-14 w-14 shrink-0 p-2 shadow-[inset_0_0_0_1px_var(--m-line)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={quote.lines[0].logo} alt="" />
              </span>
            ) : null}
            <span className="min-w-0">{quote.company.name}</span>
          </span>
        }
      >
        <StatusPill status={quote.status} direct={quote.direct} />
      </Sidhuvud>

      <section className="m-kort grid gap-5 p-6">
        <dl className="grid grid-cols-3 gap-4">
          {[
            [quote.direct ? "Order" : "Offert", quote.id],
            ["Inkom", fmtDay(quote.createdAt)],
            ["Behövs", quote.needBy ? fmtDay(quote.needBy) : "–"],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="m-oga-utan">{k}</dt>
              <dd className="mt-1.5 truncate text-[15px] font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
        <QuoteFlow status={quote.status} direct={quote.direct} mall />
      </section>

      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 content-start gap-[14px]">
          {quote.message ? (
            <section className="m-kort p-6">
              <p className="m-oga-utan">Från {quote.company.contact}</p>
              <blockquote className="mt-3 text-[15px] leading-relaxed">”{quote.message}”</blockquote>
            </section>
          ) : null}

          <Kort rubrik="Produkter" slut={<span className="m-antal">{quote.lines.length}</span>}>
            <QuoteLines quote={quote} cost edit={canEdit(quote.status) ? { quoteId: quote.id, markup: reseller.markup } : undefined} mall />
          </Kort>

          {quote.status === "ny" ? (
            <Kort rubrik="Skicka offerten">
              <div className="border-t border-[var(--m-line)] px-6 py-6">
                <SendQuote id={quote.id} contact={quote.company.contact} email={quote.company.email} />
              </div>
            </Kort>
          ) : null}

          {quote.status === "skickad" ? (
            <Kort
              rubrik="Väntar på kunden"
              slut={
                <Ruta knapp={{ label: "Skicka igen", className: "m-knapp-tyst m-liten" }} titel="Skicka igen">
                  <SendQuote id={quote.id} contact={quote.company.contact} email={quote.company.email} reply={quote.reply} resend />
                </Ruta>
              }
            >
              <LiveRefresh />
              <div className="border-t border-[var(--m-line)] px-6 pb-6 pt-2">
                <dl className="m-uppgifter [&>div:first-child]:border-t-0">
                  {quote.mailed && !quote.mailed.error ? (
                    <div>
                      <dt>Mejlad</dt>
                      <dd>
                        {quote.mailed.to} · {fmtWhen(quote.mailed.at)}
                      </dd>
                    </div>
                  ) : null}
                  {quote.reply ? (
                    <div>
                      <dt>Hälsning</dt>
                      <dd className="text-[var(--m-muted)]">”{quote.reply}”</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Giltig till</dt>
                    <dd>{quote.validUntil ? fmtDay(quote.validUntil) : "–"}</dd>
                  </div>
                </dl>
                {quote.mailed?.error ? (
                  <p role="alert" className="m-fel mt-3">
                    {quote.mailed.error === "not_configured" ? "E-post är inte inkopplad än, så mejlet gick inte iväg." : `Mejlet till ${quote.mailed.to} gick inte fram.`} Skicka länken till kunden själv.
                  </p>
                ) : null}
                <div className="mt-5 flex flex-wrap gap-2">
                  <CopyLink url={links.page} label="Kopiera kundens länk" className="m-knapp m-liten" />
                  <a href={`/api/v1/newwave/quotes/mejl?id=${quote.id}`} target="_blank" rel="noreferrer" className="m-knapp-tyst m-liten">
                    Visa mejlet
                  </a>
                  <a href={`/api/v1/newwave/quotes/pdf?t=${quote.token}`} className="m-knapp-tyst m-liten">
                    PDF
                  </a>
                </div>
              </div>
            </Kort>
          ) : null}

          {quote.status === "nekad" ? (
            <Kort rubrik={`${quote.company.contact} tackade nej`} slut={quote.declined ? <span className="m-dam">{fmtWhen(quote.declined.at)}</span> : null}>
              {quote.declined?.reason ? <p className="border-t border-[var(--m-line)] px-6 py-4 text-[15px]">”{quote.declined.reason}”</p> : null}
              <div className="border-t border-[var(--m-line)] px-6 py-6">
                <SendQuote id={quote.id} contact={quote.company.contact} email={quote.company.email} reply={quote.reply} resend />
              </div>
            </Kort>
          ) : null}

          {order ? (
            <section className="m-kort flex flex-wrap items-center justify-between gap-3 p-6">
              <p className="font-semibold">Ordern ligger hos New Wave</p>
              <Link href="/newwave/new-wave/ordrar" className="m-lank">
                Så ser New Wave ordern →
              </Link>
            </section>
          ) : null}
        </div>

        <aside className="grid min-w-0 content-start gap-[14px]">
          <section className="m-kort p-6">
            <p className="m-oga">Kund</p>
            <p className="mt-4 font-semibold">{quote.company.contact}</p>
            <p className="m-dam [overflow-wrap:anywhere]">{quote.company.email}</p>
            {quote.company.phone ? <p className="m-dam">{quote.company.phone}</p> : null}
            {quote.status !== "ny" ? (
              <Link href={link} className="m-knapp-tyst m-liten mt-5">
                {quote.direct ? "Kundens ordersida" : "Kundens offertsida"}
              </Link>
            ) : null}
          </section>
          <section className="m-kort p-6">
            <p className="m-oga">Händelser</p>
            <div className="mt-5">
              <Timeline events={quote.events} />
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
