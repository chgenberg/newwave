import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WebshopSections } from "@/components/newwave/clubs/ShopSections";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { CountUp } from "@/components/newwave/motion/Motion";
import { CopyLink } from "@/components/newwave/shop/QuoteActions";
import { StudioButton } from "@/components/newwave/studio/StudioButton";
import { intersportPath, listProducts } from "@/lib/intersport";
import { ASA_IF } from "@/lib/newwave/club";
import { splitTitle } from "@/lib/newwave/clubCollection";
import { clubLink } from "@/lib/newwave/clubLink";
import { CATEGORIES, NW_CATALOG, seasonLabel } from "@/lib/newwave/catalog";
import { loadClubShop, shopPath } from "@/lib/newwave/clubShop";
import { Pil, Tal } from "../mall";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: `${ASA_IF.name} · Webshop` };

const catalogId = (sku: string) => NW_CATALOG.find((c) => sku.startsWith(`CRAFT-POD-${c.id.toUpperCase()}-`))?.id;
const localPath = (url: string) => (url.startsWith("http") ? new URL(url).pathname : url);
const fmtDate = (iso: string) => new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" }).format(new Date(iso));

/** Klubbens webshop: kollektionerna från Material överst, sedan texter, kontakt, foto och sortiment som alla klubbar har. */
export default async function WebshopPage() {
  const [shop, products, link] = await Promise.all([loadClubShop(ASA_IF.id), listProducts(ASA_IF.id), clubLink(ASA_IF.id, "shop")]);
  if (!shop) notFound();
  const hidden = new Set(shop.content.hidden);
  const drops = new Set(products.map((p) => p.dropId)).size;
  const home = shopPath(ASA_IF.id);

  const adress = new URL(link);

  const collection = (
    <section id="kollektion" aria-labelledby="kollektion-rubrik" className="scroll-mt-24">
      <Kort
        rubrik={<span id="kollektion-rubrik">Kollektionerna</span>}
        slut={
          <span className="flex flex-wrap justify-end gap-x-4 gap-y-1">
            <Link href={`${home}#kollektion`} className="m-lank">
              I butiken ↗
            </Link>
            <Link href={intersportPath(ASA_IF.id)} className="m-lank">
              Hos Intersport ↗
            </Link>
          </span>
        }
      >
        {products.length === 0 ? (
          <p className="m-tomt">Ingen kollektion än.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-[14px] px-4 pb-4 sm:grid-cols-3 sm:px-6 sm:pb-6">
            {products.map((p) => {
              const img = p.images.find((i) => i.kind === "foto") ?? p.images[0];
              const { slogan, name } = splitTitle(p.title);
              const id = catalogId(p.sku);
              return (
                <li key={p.id} className="relative min-w-0">
                  <Link href={`/newwave/klubb/webshop/${p.id}`} className="group block rounded-[var(--m-r-sm)] p-1 transition-colors duration-200 hover:bg-[var(--m-hov)]">
                    <span className="m-bild aspect-[3/4] w-full shadow-[inset_0_0_0_1px_var(--m-line)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.url} alt={img.alt} className={`p-2 ${hidden.has(p.id) ? "opacity-40" : ""}`} />
                      {hidden.has(p.id) ? <span className="m-marke absolute left-2 top-2">Dold</span> : null}
                    </span>
                    <span className="mt-3 flex items-end justify-between gap-2 px-1 pb-1">
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-semibold">{slogan}</span>
                        <span className="m-dam block truncate">
                          {name} · {fmtDate(p.publishedAt)}
                        </span>
                        <span className="mt-0.5 block text-[14px] font-semibold">{p.priceSek} kr</span>
                      </span>
                      <Pil className="group-hover:bg-[var(--m-ink)] group-hover:text-[var(--m-on-ink)] group-hover:shadow-none" />
                    </span>
                  </Link>
                  {id ? <StudioButton productId={id} art={{ light: localPath(p.printFileUrl), label: "klubbens motiv" }} initial={p.custom?.design} color={p.custom?.color} target={{ kind: "shop", clubId: ASA_IF.id, shopProductId: p.id }} wordmarkClub={ASA_IF} /> : null}
                </li>
              );
            })}
          </ul>
        )}
      </Kort>
    </section>
  );

  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel="Webshop" />

      <div className="grid grid-cols-2 gap-[14px] md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
        <div className="m-kort m-upp col-span-2 min-w-0 px-6 py-5 md:col-span-1">
          <p className="m-oga">Adress</p>
          <div className="mt-4 truncate text-[22px] font-extrabold tracking-[-0.03em]" title={link}>
            {adress.host}
          </div>
          <div className="m-dam mt-1 truncate font-[family-name:var(--m-mono)] text-[12px]">{adress.pathname}</div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href={home} className="m-knapp m-liten">
              Öppna butiken
            </Link>
            <CopyLink url={link} label="Kopiera länk" />
          </div>
        </div>
        <Tal oga="Produkter" i={1}>
          <CountUp value={String(products.length)} />
        </Tal>
        <Tal oga="Kollektioner" i={2}>
          <CountUp value={String(drops)} />
        </Tal>
        <div className="col-span-2 grid md:col-span-1">
          <Tal oga="Lager" i={3}>
            0 st
          </Tal>
        </div>
      </div>

      <WebshopSections shop={shop} lead={{ id: "kollektion", label: "Kollektioner", node: collection }} />

      <details className="m-kort group mt-6">
        <summary className="flex cursor-pointer list-none items-center gap-4 px-6 py-5 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0 flex-1">
            <p className="m-rubrik2">Sortiment att trycka på</p>
            <div className="m-dam mt-1 truncate">
              {NW_CATALOG.length} produkter i {CATEGORIES.length} kategorier · från {Math.min(...NW_CATALOG.map((p) => p.priceSek))} kr
            </div>
          </div>
          <span aria-hidden className="m-rund transition-transform duration-300 group-open:rotate-180">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
        </summary>
        <div className="grid gap-7 border-t border-[var(--m-line)] px-4 py-5 sm:px-6">
          {CATEGORIES.map((cat) => (
            <section key={cat}>
              <p className="m-oga">{cat}</p>
              <ul className="mt-4 grid grid-cols-2 gap-[14px] sm:grid-cols-4">
                {NW_CATALOG.filter((p) => p.category === cat).map((p) => (
                  <li key={p.id} className="min-w-0">
                    <div className="m-bild relative aspect-square w-full shadow-[inset_0_0_0_1px_var(--m-line)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.photo} alt={p.name} loading="lazy" />
                      <StudioButton
                        productId={p.id}
                        art={{ light: `/api/v1/brand/${ASA_IF.id}/skold-farg.png`, dark: `/api/v1/brand/${ASA_IF.id}/skold-vit.png`, label: "klubbens märke" }}
                        target={{ kind: "new-shop", clubId: ASA_IF.id }}
                        wordmarkClub={ASA_IF}
                        label="Designa"
                      />
                    </div>
                    <div className="mt-2.5 truncate text-[14px] font-semibold">
                      {p.name} <span className="font-normal text-[var(--m-muted)]">· {p.priceSek} kr</span>
                    </div>
                    <div className="m-dam truncate">
                      {p.garmentColor} · {seasonLabel(p.seasons)}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </details>
    </div>
  );
}
