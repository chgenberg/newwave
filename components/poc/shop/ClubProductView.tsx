/* eslint-disable @next/next/no-img-element -- mockuperna ritas per klubb */
import Link from "next/link";
import { DELIVERY_DAYS } from "@/components/newwave/clubshop/pricing";
import { arEgenSku } from "@/lib/egna/ord";
import type { CatalogProduct } from "@/lib/poc/types";
import { ClubProductTile } from "./ClubProducts";
import { type ShopProdukt, shopStock } from "./data";

/**
 * Crafts klubbprodukt i klubbshoppen; `children` är köprutan (med lagret, ClubBuyBox). Bilden är bara plagget med
 * trycket på vit bakgrund – samma bild som går till New Wave och Intersport. Miljöbilderna och 3D-bilderna är klubbens
 * material och visas inte i butiken.
 */
export async function ClubProductView({ product, base, more, clubName, home, children }: { product: ShopProdukt; base?: CatalogProduct; more: ShopProdukt[]; clubName: string; home: string; children: React.ReactNode }) {
  const stock = await shopStock(more);
  const made = product.kind === "halsduk" ? "Stickas på beställning" : arEgenSku(product.sku) ? "Görs på beställning" : "Trycks på beställning";
  const sizes = base?.sizes ?? [];
  const details = [
    ["Produkt", base?.name ?? (product.kind === "halsduk" ? "Halsduk" : "Plagg")],
    ["Storlekar", sizes.length > 1 ? `${sizes[0]}–${sizes.at(-1)}` : "One size"],
    ["Leverans", `${made}, ${DELIVERY_DAYS[0]}–${DELIVERY_DAYS[1]} arbetsdagar`],
  ];
  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6">
      <nav aria-label="Brödsmulor" className="pt-5 text-[13px] text-[#6F6B63]">
        <Link href={home} className="hover:text-[#111]">
          {clubName}
        </Link>
        {" / "}
        <Link href={`${home}#klubbkollektionen`} className="hover:text-[#111]">
          Klubbkollektionen
        </Link>
        {" / "}
        <span className="text-[#111]">{product.title}</span>
      </nav>

      <div className="mt-4 grid gap-8 lg:grid-cols-[1.15fr_1fr] lg:gap-12">
        <div className="min-w-0 lg:self-start">
          {product.mockupUrl ? (
            <img src={product.mockupUrl} alt={product.title} className="aspect-square w-full rounded-[24px] border border-[#ECEAE5] bg-white object-contain" />
          ) : (
            <div className="aspect-square w-full rounded-[24px] border border-[#ECEAE5] bg-white" />
          )}
        </div>

        <div className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <p className="text-[12.5px] font-semibold uppercase tracking-[0.16em] text-[#6F6B63]">Klubbkollektionen</p>
          <h1 className="mt-1 text-[30px] font-black leading-[1.05] tracking-[-0.02em] [overflow-wrap:anywhere] sm:text-[38px]">{product.title}</h1>
          {product.pris ? <p className="mt-3 text-[24px] font-bold">{product.pris}</p> : null}
          <p className={`text-[13px] text-[#6F6B63] ${product.pris ? "" : "mt-3"}`}>{product.pris ? "Inklusive moms · " : "Priset sätts i klubbens shop hos Intersport · "}{made.toLowerCase()}</p>
          {children}
          <dl className="mt-8 divide-y divide-[#ECEAE5] border-y border-[#ECEAE5] text-[14px]">
            {details.map(([k, val]) => (
              <div key={k} className="grid grid-cols-[110px_1fr] gap-3 py-3">
                <dt className="text-[#6F6B63]">{k}</dt>
                <dd>{val}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {more.length ? (
        <section className="mt-16">
          <h2 className="text-[22px] font-black tracking-[-0.02em]">Mer ur klubbkollektionen</h2>
          <ul className="mt-4 grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-4 md:grid-cols-4">
            {more.map((p) => (
              <li key={p.id} className="min-w-0">
                <ClubProductTile product={p} href={`${home}/${p.id}`} stock={stock.get(p.id)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
