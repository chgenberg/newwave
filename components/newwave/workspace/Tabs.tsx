"use client";

import Link from "next/link";
import { useState } from "react";
import { type BrandKit, kitAccent } from "@/lib/newwave/brandKit";
import { NW_CATALOG, nwProduct } from "@/lib/newwave/catalog";
import { METHOD_INFO, type Design, designSummary, estimate, fmtWeekday, zoneLabel } from "@/lib/newwave/marking";
import { type OccasionId, occasion } from "@/lib/newwave/occasions";
import { sek } from "@/lib/newwave/reseller";
import { luminance } from "@/lib/newwave/theme";
import { wordmarkUrl } from "@/lib/newwave/wordmark/spec";
import { PLACEHOLDER } from "../shop/cart";
import { ProductMock } from "../shop/ProductMock";
import { Kryss } from "../mall/Ruta";
import { Kort, Sidhuvud } from "../mall/Sidhuvud";
import { ShopFrame, ShopHome } from "../shop/Storefront";

/** `sent` när produkten lagts ut, skickats eller offererats; en ny design nollställer den. */
export type Item = { id: string; color: string; design: Design; preview?: string; sent?: boolean };

/** Flikarna utanför designen är sidor i mallen: m-sida, Sidhuvud, kort med rader. */
export const PAGE = "m-sida w-full pb-10";
export const GHOST = "m-knapp-tyst";
export const SOLID = "m-knapp";

/** Designens wordmark ritat med en klubbs namn, färger och märke. */
export const wordmarkLogos = (d: Design, clubId: string) => (d.wordmark ? { logo: wordmarkUrl(d.wordmark, clubId, "light", 1200, "png", d.sizeCm), logoDark: wordmarkUrl(d.wordmark, clubId, "dark", 1200, "png", d.sizeCm) } : null);

export const logoOf = (kit: BrandKit, d: Design, clubId?: string) =>
  (clubId && wordmarkLogos(d, clubId)) || { logo: d.logo ?? kit.logo ?? PLACEHOLDER.light, logoDark: d.logo ? d.logoDark : (kit.logoDark ?? (kit.logo ? undefined : PLACEHOLDER.dark)) };

export function Empty({ onStart }: { onStart: () => void }) {
  return (
    <div className="m-kort grid justify-items-center gap-4 px-6 py-14 text-center">
      <p className="m-rubrik2">Kollektionen är tom</p>
      <button type="button" onClick={onStart} className={SOLID}>
        Skapa kollektion
      </button>
    </div>
  );
}

/** Återförsäljarens tillfällen: samma kollektioner som kunderna sätter ihop i butikens eventverktyg. */
type Occasions = { offered: OccasionId[]; current: OccasionId | null; onPick: (id: OccasionId) => void; slug: string };

export function CollectionTab({ kit, club, items, onEdit, onRemove, onStart, next, occasions }: { kit: BrandKit; club?: string; items: Item[]; onEdit: (id: string) => void; onRemove: (id: string) => void; onStart: () => void; next: { label: string; go: () => void }; occasions?: Occasions }) {
  const total = items.reduce((sum, i) => sum + (nwProduct(i.id)?.priceSek ?? 0), 0);
  const current = occasions?.current ? occasion(occasions.current) : undefined;
  return (
    <div className={PAGE}>
      <Sidhuvud oga={kit.name} titel={current ? `Kollektion för ${current.name.toLowerCase()}` : "Kollektion"}>
        {items.length ? (
          <button type="button" onClick={next.go} className={SOLID}>
            {next.label}
          </button>
        ) : null}
      </Sidhuvud>
      {occasions && items.length ? <OccasionChips occasions={occasions} /> : null}
      {items.length ? (
        <>
          <ul className="grid grid-cols-2 gap-[14px] min-[700px]:grid-cols-3 min-[1100px]:grid-cols-4">
            {items.map((i) => {
              const p = nwProduct(i.id);
              if (!p) return null;
              return (
                <li key={i.id} className="m-kort m-kort-lyft group overflow-hidden p-2">
                  <button type="button" onClick={() => onEdit(i.id)} className="block w-full overflow-hidden rounded-[var(--m-r-sm)] bg-[var(--m-bild)] text-left" aria-label={`Öppna ${p.name} i studion`}>
                    {i.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={i.preview} alt={p.name} className="aspect-square w-full object-contain" />
                    ) : (
                      <ProductMock product={p} {...logoOf(kit, i.design, club)} zone={i.design.zone} className="bg-[var(--m-bild)]!" />
                    )}
                  </button>
                  <div className="flex items-start justify-between gap-2 px-2 pb-1 pt-3">
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-semibold">{p.name}</span>
                      <span className="m-dam block truncate text-[12.5px]">
                        {i.sent ? "✓ Skickad · " : ""}
                        {designSummary(p, i.design)}
                      </span>
                    </span>
                    <button type="button" onClick={() => onRemove(i.id)} aria-label={`Ta bort ${p.name}`} className="m-rund m-kryss h-8 w-8">
                      <Kryss />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="m-dam">
            {items.length} {items.length === 1 ? "produkt" : "produkter"} · från {sek(total)} för en av varje
          </p>
          {occasions ? <InShop slug={occasions.slug} /> : null}
        </>
      ) : occasions ? (
        <OccasionStart occasions={occasions} onStart={onStart} />
      ) : (
        <Empty onStart={onStart} />
      )}
    </div>
  );
}

function OccasionStart({ occasions, onStart }: { occasions: Occasions; onStart: () => void }) {
  return (
    <>
      <ul className="grid grid-cols-2 gap-[14px] min-[1100px]:grid-cols-3">
        {occasions.offered.map((id) => {
          const o = occasion(id)!;
          return (
            <li key={id}>
              <button type="button" onClick={() => occasions.onPick(id)} className="m-kort m-kort-lyft group block w-full overflow-hidden text-left">
                <span className="block aspect-[3/2] overflow-hidden bg-[var(--m-tint)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={o.scene} alt="" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" loading="lazy" />
                </span>
                <span className="flex items-start justify-between gap-2 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block text-[14.5px] font-semibold">{o.name}</span>
                    <span className="m-dam block truncate text-[12.5px]">{o.hint}</span>
                  </span>
                  <span className="m-dam shrink-0 text-[12.5px] tabular-nums">{o.products.length} st</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onStart} className="m-lank">
          Skapa en kollektion utan tillfälle
        </button>
        <InShop slug={occasions.slug} />
      </div>
    </>
  );
}

function OccasionChips({ occasions }: { occasions: Occasions }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="m-oga-utan">Tillfälle</span>
      <div className="m-val" role="group" aria-label="Tillfälle">
        {occasions.offered.map((id) => (
          <button key={id} type="button" aria-pressed={occasions.current === id} onClick={() => occasions.onPick(id)}>
            {occasion(id)!.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Eventsidan i återförsäljarens butik, där kunderna har samma verktyg. */
function InShop({ slug }: { slug: string }) {
  return (
    <div>
      <Link href={`/newwave/s/${slug}#event`} className={GHOST}>
        Öppna eventsidan
      </Link>
    </div>
  );
}

export function ShopTab({ kit, items, onStart }: { kit: BrandKit; items: Item[]; onStart: () => void }) {
  const primary = kitAccent(kit);
  const accent = kit.colors.find((c) => c.hex !== primary && luminance(c.hex) < 0.85)?.hex ?? primary;
  const shop = {
    slug: "studio",
    name: kit.name,
    logo: kit.logo ?? undefined,
    theme: { primary, accent, background: "#F6F6F3" },
    texts: { shopName: kit.name, tagline: "Klubbshop", heroTitle: `${kit.name} – kollektionen`, heroText: "Allt i klubbens färger, tryckt på beställning.", about: "", email: "", phone: "" },
    products: items.length ? items.map((i) => i.id) : NW_CATALOG.slice(0, 8).map((p) => p.id),
    markup: 0,
  };
  return (
    <div className={PAGE}>
      <Sidhuvud oga="Förhandsvisning" titel="Klubbshop">
        {items.length ? null : (
          <button type="button" onClick={onStart} className={GHOST}>
            Skapa kollektion
          </button>
        )}
        <Link href="/newwave/shop/butiken" className={SOLID}>
          Bygg butiken
        </Link>
      </Sidhuvud>
      <div className="m-kort overflow-hidden">
        <div className="pointer-events-none select-none" aria-hidden>
          <ShopFrame shop={shop} preview>
            <ShopHome shop={shop} preview />
          </ShopFrame>
        </div>
      </div>
    </div>
  );
}

/** Laddar ner tryckfilerna för en position; servern gör dem med samma motor som hubbens leveranser. */
function PrintFiles({ kit, club, item, position, label }: { kit: BrandKit; club?: string; item: Item; position: number; label: string }) {
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const download = async () => {
    setState("busy");
    try {
      const res = await fetch("/api/v1/newwave/print", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product: item.id, color: item.color, design: item.design, position, name: kit.name, palette: kit.colors.map((c) => c.hex), club, art: logoOf(kit, item.design, club) }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "tryckfiler.zip";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      setState("idle");
    } catch {
      setState("error");
    }
  };
  return (
    <button type="button" onClick={download} disabled={state === "busy"} aria-label={`Tryckfiler för ${label}`} className="m-knapp-tyst m-liten shrink-0">
      {state === "busy" ? "Gör filerna…" : state === "error" ? "Försök igen" : "Tryckfiler (zip)"}
    </button>
  );
}

export function ProductionTab({ kit, club, items, onStart }: { kit: BrandKit; club?: string; items: Item[]; onStart: () => void }) {
  const [today] = useState(() => new Date());
  const rows = items.flatMap((i) => {
    const p = nwProduct(i.id);
    return p ? [{ i, p, d: estimate(p, i.design, today) }] : [];
  });
  return (
    <div className={PAGE}>
      <Sidhuvud oga="New Wave trycker" titel="Produktion" />
      {rows.length ? (
        <Kort>
          <ol>
            {rows.map(({ i, p, d }, n0) => {
              const spots = [i.design, ...(i.design.extra ?? [])];
              return (
                <li key={i.id} className={`px-6 py-4 ${n0 ? "border-t border-[var(--m-line)]" : ""}`}>
                  <div className="flex items-center gap-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={i.preview ?? p.photo} alt="" className="h-12 w-12 shrink-0 rounded-[var(--m-r-sm)] bg-[var(--m-bild)] object-contain shadow-[inset_0_0_0_1px_var(--m-line)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14.5px] font-semibold">{p.name}</span>
                      <span className="m-dam block truncate">
                        {METHOD_INFO[d.method].label} · {METHOD_INFO[d.method].blurb.toLowerCase()}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[14.5px] font-semibold">{fmtWeekday(d.date)}</span>
                      <span className="m-oga-utan block">{d.days} arbetsdagar</span>
                    </span>
                  </div>
                  <ul className="mt-3 grid gap-2 min-[600px]:pl-16">
                    {spots.map((s, n) => {
                      const label = `${spots.length > 1 ? `Tryck ${n + 1} · ` : ""}${zoneLabel(p, s.zone)}`;
                      return (
                        <li key={n} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[13.5px]">
                          <span className="min-w-0">
                            <span className="font-semibold">{label}</span>
                            <span className="text-[var(--m-muted)]">
                              {" "}
                              · {s.sizeCm.toLocaleString("sv-SE")} cm · {METHOD_INFO[s.method].label.toLowerCase()}
                              {n === 0 && i.design.names?.list.length ? ` · plus ${i.design.names.list.length} namn på ${zoneLabel(p, i.design.names.zone).toLowerCase()}` : ""}
                            </span>
                          </span>
                          <PrintFiles kit={kit} club={club} item={i} position={n} label={`${p.name}, ${label.toLowerCase()}`} />
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ol>
        </Kort>
      ) : (
        <Empty onStart={onStart} />
      )}
    </div>
  );
}
