import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Nyckeltal, RundPil } from "@/components/newwave/shop/MallDelar";
import { TestAsCustomer } from "@/components/newwave/shop/ShopClient";
import { offeredOccasions } from "@/lib/newwave/occasions";
import { BUILDER_STEPS, fmtDay, shopUrl, stepsDone, withinDays } from "@/lib/newwave/reseller";
import { CURRENT_RESELLER, getReseller, quotesFor } from "@/lib/newwave/shopState";
import { shopVars } from "@/lib/newwave/theme";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Butiken · Återförsäljarens dashboard" };

export default async function Butiken() {
  const [reseller, quotes] = await Promise.all([getReseller(CURRENT_RESELLER), quotesFor(CURRENT_RESELLER)]);
  if (!reseller) return null;
  const live = reseller.status === "publicerad";
  const recent = quotes.filter((q) => withinDays(q.createdAt, 30));
  const done = stepsDone(reseller);
  const events = offeredOccasions(reseller);
  const summary: Record<(typeof BUILDER_STEPS)[number]["id"], string> = {
    varumarke: reseller.brandbook ? "Logga och grafisk profil" : reseller.logo ? "Logga klar" : "Ingen logga än",
    hemsidan: [reseller.texts.heroTitle ? "Startsida" : "", reseller.texts.about ? "Om oss" : "", reseller.texts.email || reseller.texts.phone ? "kontakt" : ""].filter(Boolean).join(", ") || "Texterna saknas",
    sortiment: `${reseller.products.length} produkter · påslag ${reseller.markup} % · ${events.length ? `event: ${events.map((o) => o.name.toLowerCase()).join(", ")}` : "inga event"}`,
    publicera: live ? "Live – länk, QR-kod och mejl" : "Inte publicerad än",
  };

  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel="Butiken">
        {live ? (
          <Link href="/newwave/shop/butiken/ny" className="m-knapp-tyst">
            Bygg om från en webbplats
          </Link>
        ) : null}
      </Sidhuvud>

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <section className="m-kort col-span-2 flex min-w-0 flex-col justify-between gap-6 p-6 lg:col-span-1">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="m-oga">Adress</p>
              <p className="mt-3 text-[22px] font-extrabold leading-tight tracking-[-0.03em] [overflow-wrap:anywhere] sm:text-[26px]">{shopUrl(reseller)}</p>
            </div>
            <span className={`m-marke shrink-0 ${live ? "m-gron" : "m-gul"}`}>{live ? "Live" : "Utkast"}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {live ? (
              <TestAsCustomer slug={reseller.slug} className="m-knapp" />
            ) : (
              <Link href="/newwave/shop/butiken/redigera?flik=publicera" className="m-knapp">
                Publicera
              </Link>
            )}
            <span className="m-dam">Uppdaterad {fmtDay(reseller.updatedAt)}</span>
          </div>
        </section>
        <Nyckeltal oga="Produkter" varde={String(reseller.products.length)} under={<span className="m-dam">påslag {reseller.markup} %</span>} />
        <Nyckeltal oga="Inkommet 30 dagar" varde={String(recent.length)} href="/newwave/shop/offerter" />
      </div>

      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <section className="m-kort flex min-h-[240px] flex-col justify-between gap-6 overflow-hidden bg-[var(--shop-bg)]! p-6 text-[var(--shop)]" style={shopVars(reseller.theme)} aria-label="Butikens startsida">
          {reseller.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={reseller.logo} alt={reseller.name} className="h-11 w-auto max-w-[200px] object-contain object-left" />
          ) : (
            <p className="text-[18px] font-bold">{reseller.texts.shopName || reseller.name}</p>
          )}
          <div>
            <p className="line-clamp-2 text-[24px] font-bold leading-tight tracking-tight">{reseller.texts.heroTitle || "Rubrik till startsidan"}</p>
            <span className="mt-3 inline-flex h-8 items-center rounded-full bg-[var(--shop-accent)] px-3.5 text-[12.5px] font-semibold text-[var(--shop-on-accent)]">Se produkterna</span>
          </div>
        </section>

        <Kort rubrik="Ändra butiken">
          <ul>
            {BUILDER_STEPS.map((s) => (
              <li key={s.id}>
                <Link href={`/newwave/shop/butiken/redigera?flik=${s.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px] py-3">
                  <span className="min-w-0">
                    <span className="block font-semibold">{s.label}</span>
                    <span className="m-dam block truncate">{summary[s.id]}</span>
                  </span>
                  <span className={`m-marke ${done[s.id] ? "m-gron" : "m-orange"}`}>{done[s.id] ? "Klart" : "Inte klart"}</span>
                  <RundPil />
                </Link>
              </li>
            ))}
          </ul>
        </Kort>
      </div>
    </div>
  );
}
