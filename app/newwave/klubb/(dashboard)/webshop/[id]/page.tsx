import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductDetail } from "@/components/newwave/ProductDetail";
import { ASA_IF as CLUB } from "@/lib/club";
import { listProducts } from "@/lib/intersport";
import { ASA_IF } from "@/lib/newwave/club";
import { NW_CATALOG, seasonLabel } from "@/lib/newwave/catalog";
import { splitTitle } from "@/lib/newwave/clubCollection";
import { Pil } from "../../mall";

export const dynamic = "force-dynamic";

const catalogId = (sku: string) => NW_CATALOG.find((c) => sku.startsWith(`CRAFT-POD-${c.id.toUpperCase()}-`))?.id;
const localPath = (url: string) => (url.startsWith("http") ? new URL(url).pathname : url);
const fmtDate = (iso: string) => new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "long", timeZone: "Europe/Stockholm" }).format(new Date(iso));

async function find(id: string) {
  const all = await listProducts(ASA_IF.id);
  return { all, p: all.find((x) => x.id === id) };
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { p } = await find((await params).id);
  return { title: p ? `${splitTitle(p.title).slogan} · ${splitTitle(p.title).name} · ${ASA_IF.name}` : `${ASA_IF.name} · Webshop` };
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { all, p } = await find((await params).id);
  if (!p) notFound();
  const { slogan, name: product } = splitTitle(p.title);
  const cid = catalogId(p.sku);
  const item = NW_CATALOG.find((c) => c.id === cid);
  const same = all.filter((x) => x.id !== p.id && x.dropId === p.dropId);
  const more = (same.length ? same : all.filter((x) => x.id !== p.id)).slice(0, 4);

  const facts: [string, string][] = [
    ...(item
      ? ([
          ["Färg", item.garmentColor],
          ["Tryck", `${item.printArea.method}, upp till ${item.printArea.widthCm} × ${item.printArea.heightCm} cm`],
          ["Passar till", item.use.charAt(0).toUpperCase() + item.use.slice(1)],
          ["Säsong", seasonLabel(item.seasons).replace(/^./, (c) => c.toUpperCase())],
        ] as [string, string][])
      : []),
    ["Tillverkning", "Trycks på beställning – inget lager, inget svinn"],
    ["Kollektion", `${p.signal} · ute sedan ${fmtDate(p.publishedAt)}`],
    ["Artikelnummer", p.sku],
  ];

  return (
    <div className="m-sida">
      <ProductDetail
        studio={
          cid
            ? {
                productId: cid,
                art: { light: localPath(p.printFileUrl), label: "klubbens motiv" },
                initial: p.custom?.design,
                color: p.custom?.color,
                brandColor: CLUB.palette[0]?.hex,
                target: { kind: "shop", clubId: ASA_IF.id, shopProductId: p.id },
                wordmarkClub: ASA_IF,
              }
            : undefined
        }
        title={`${slogan} · ${product}`}
        images={p.images}
        printUrl={localPath(p.printFileUrl)}
        sizes={p.sizes}
        shopUrl={`${CLUB.intersportShopUrl}?drop=${p.dropId}`}
        header={
          <>
            <p className="m-oga">
              {product} · {p.signal}
            </p>
            <h1 className="m-rubrik [overflow-wrap:anywhere]">{slogan}</h1>
            <p className="m-tal mt-5">{p.priceSek} kr</p>
            <p className="m-dam mt-4 text-[14.5px] leading-relaxed">{p.description}</p>
          </>
        }
        details={
          <dl className="m-uppgifter mt-6">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd className="text-[14px]">{v}</dd>
              </div>
            ))}
          </dl>
        }
      />

      {more.length ? (
        <section className="mt-6 grid gap-[14px]">
          <h2 className="m-rubrik2">{same.length ? "Fler i samma kollektion" : "Mer i butiken"}</h2>
          <ul className="grid grid-cols-2 gap-[14px] sm:grid-cols-4">
            {more.map((x) => {
              const n = splitTitle(x.title);
              const img = x.images.find((i) => i.kind === "foto") ?? x.images[0];
              return (
                <li key={x.id} className="min-w-0">
                  <Link href={`/newwave/klubb/webshop/${x.id}`} className="m-kort m-kort-lyft group flex h-full flex-col p-3">
                    <span className="m-bild aspect-[3/4] w-full">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.url} alt={img.alt} className="p-2" />
                    </span>
                    <span className="mt-3 flex items-end justify-between gap-2 px-1 pb-1">
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-semibold">{n.name}</span>
                        <span className="m-dam block">{x.priceSek} kr</span>
                      </span>
                      <Pil className="group-hover:bg-[var(--m-ink)] group-hover:text-[var(--m-on-ink)] group-hover:shadow-none" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
