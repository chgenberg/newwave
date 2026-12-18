"use client";

import { useEffect, useState } from "react";
import { type BrandKit, DEFAULT_KIT, kitAccent, readKit } from "@/lib/newwave/brandKit";
import { CATEGORIES, FEATURED_CATEGORY, NW_CATALOG, type NwProduct, nwProduct } from "@/lib/newwave/catalog";
import { defaultDesign, sanitizeDesign } from "@/lib/newwave/marking";
import { type OccasionId, isOccasion, occasion as occasionOf } from "@/lib/newwave/occasions";
import { collectionDesign, findCollection } from "@/lib/newwave/wordmark/collections";
import { HubMarke } from "../HubFooter";
import { HubSwitch } from "../HubSwitch";
import { PLACEHOLDER } from "../shop/cart";
import { ProductMock } from "../shop/ProductMock";
import { DesignStudio, type StudioResult } from "../studio/DesignStudio";
import { BrandTools } from "./BrandTools";
import { ClubPreview, ClubsTab, PublishTab, QuoteTab, readRegistryClub } from "./Destinations";
import { type Role, type WorkspaceClub, clubKit, storageKey } from "./roles";
import { CollectionTab, type Item, ProductionTab, ShopTab } from "./Tabs";
import "./workspace.css";

/** Fliken efter kollektionen: dit designen tar vägen för den som designar. */
const DESTINATION: Record<Role["kind"], { id: string; label: string; next: string }> = {
  studio: { id: "klubbshop", label: "Klubbshop", next: "Se klubbshopen" },
  klubb: { id: "butik", label: "Butiken", next: "Lägg ut i butiken" },
  craft: { id: "klubbar", label: "Klubbarna", next: "Skicka till klubbarna" },
  shop: { id: "offert", label: "Offert", next: "Gör en offert" },
};

/** Det som visas under "Skapa även": samma tryck på fler produkter. */
const ALSO = ["p004", "p012", "p009", "p020", "p001"];
const START = "p001";

function readItems(raw: unknown, allowed: (id: string) => boolean): Item[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => {
    const p = r && typeof r.id === "string" && allowed(r.id) ? nwProduct(r.id) : undefined;
    const design = p ? sanitizeDesign(p, r.design) : undefined;
    return p && design ? [{ id: p.id, color: typeof r.color === "string" ? r.color : p.garmentHex, design, sent: r.sent === true }] : [];
  });
}

function Picker({ products, current, onPick }: { products: NwProduct[]; current: string; onPick: (id: string) => void }) {
  const cats = CATEGORIES.filter((c) => products.some((p) => p.category === c));
  const [cat, setCat] = useState(cats.includes(FEATURED_CATEGORY) ? FEATURED_CATEGORY : (nwProduct(current)?.category ?? cats[0]));
  return (
    <div>
      <p className="drawer-label">Produkt</p>
      <div className="cz-chips mb-3" role="group" aria-label="Kategori">
        {cats.map((c) => (
          <button key={c} type="button" aria-pressed={c === cat} onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {products
          .filter((p) => p.category === cat)
          .map((p) => (
            <button key={p.id} type="button" onClick={() => onPick(p.id)} aria-pressed={p.id === current} className="group overflow-hidden rounded-[var(--m-r-sm)] bg-[var(--m-bild)] text-left shadow-[inset_0_0_0_1px_var(--m-line)] transition-shadow hover:shadow-[inset_0_0_0_1px_var(--m-line-2)] aria-pressed:shadow-[inset_0_0_0_2px_var(--m-ink)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.photo} alt="" className="aspect-square w-full object-contain p-1.5 transition duration-300 group-hover:scale-105" loading="lazy" />
              <span className="block truncate px-2 pb-2 text-[12px] font-semibold">{p.name}</span>
            </button>
          ))}
      </div>
    </div>
  );
}

function Also({ kit, also, items, collectLabel, onPick, onCollect }: { kit: BrandKit; also: NwProduct[]; items: Item[]; collectLabel: string; onPick: (id: string) => void; onCollect: () => void }) {
  // Formen (kolumn, remsa under scenen eller rad på telefon) står i workspace.css.
  return (
    <div className="nw-also">
      <p className="m-oga-utan">Skapa även</p>
      <div className="nw-also-rad">
        <ul className="nw-also-lista">
          {also.map((p) => {
            const saved = items.some((i) => i.id === p.id);
            return (
              <li key={p.id}>
                <button type="button" onClick={() => onPick(p.id)} className="group block w-full overflow-hidden rounded-[var(--m-r-sm)] bg-[var(--m-bild)] text-left shadow-[inset_0_0_0_1px_var(--m-line)] transition-shadow hover:shadow-[inset_0_0_0_1px_var(--m-line-2)]" aria-label={`Designa ${p.name}`}>
                  <ProductMock product={p} logo={kit.logo ?? PLACEHOLDER.light} logoDark={kit.logoDark ?? (kit.logo ? undefined : PLACEHOLDER.dark)} className="bg-[var(--m-bild)]! transition duration-500 group-hover:scale-105" />
                  <span className="nw-also-namn">
                    <span aria-hidden className="text-[var(--m-muted)]">
                      {saved ? "✓" : "+"}
                    </span>
                    <span className="truncate">{p.name}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="nw-also-slut">
          {items.length ? (
            <p className="m-dam">
              {items.length} {items.length === 1 ? "produkt" : "produkter"} i kollektionen
            </p>
          ) : null}
          <button type="button" onClick={onCollect} className="m-knapp justify-between">
            {collectLabel}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Designmotorn med varumärket, kollektionen, rollens nästa steg och produktionen. På förstasidan med eget kort och
 * egen toppmeny; i en dashboard (`embedded`) bara flikarna, eftersom dashboardens skal redan har toppraden.
 */
export function Workspace({ role, embedded = false }: { role: Role; embedded?: boolean }) {
  const allowed = role.kind === "craft" || role.kind === "shop" ? new Set(role.products) : null;
  const products = allowed ? NW_CATALOG.filter((p) => allowed.has(p.id)) : NW_CATALOG;
  const can = (id: string) => !allowed || allowed.has(id);
  const start = can(START) ? START : products[0].id;
  const base = role.kind === "klubb" || role.kind === "shop" ? role.kit : DEFAULT_KIT;
  const dest = DESTINATION[role.kind];
  const tabs = [
    { id: "design", label: "Design" },
    { id: "kollektion", label: "Kollektion" },
    { id: dest.id, label: dest.label },
    { id: "produktion", label: "Produktion" },
  ];
  const key = storageKey(role);

  const [kit, setKit] = useState<BrandKit>(base);
  const [previewClub, setPreviewClub] = useState(role.kind === "craft" ? role.clubs[0]?.id : undefined);
  const [registryPick, setRegistryPick] = useState<WorkspaceClub | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [productId, setProductId] = useState(start);
  const [tab, setTab] = useState("design");
  const [occasion, setOccasion] = useState<OccasionId | null>(null);
  const [loaded, setLoaded] = useState(false);
  const occasions = role.kind === "shop" ? role.occasions : [];

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null") as { kit?: unknown; items?: unknown; productId?: unknown; tab?: unknown; club?: unknown; registry?: unknown; occasion?: unknown } | null;
      /* eslint-disable react-hooks/set-state-in-effect -- localStorage går bara att läsa efter mount */
      const stored = readKit(saved?.kit, base);
      setKit(base.source.kind === "profil" && (stored.source.kind === "profil" || stored.source.kind === "standard") ? base : stored);
      setItems(readItems(saved?.items, can));
      if (typeof saved?.productId === "string" && can(saved.productId) && nwProduct(saved.productId)) setProductId(saved.productId);
      if (typeof saved?.tab === "string" && tabs.some((t) => t.id === saved.tab)) setTab(saved.tab);
      const registry = readRegistryClub(saved?.registry);
      if (role.kind === "craft" && typeof saved?.club === "string" && (role.clubs.some((c) => c.id === saved.club) || registry?.id === saved.club)) {
        setPreviewClub(saved.club);
        if (registry?.id === saved.club) setRegistryPick(registry);
      }
      if (isOccasion(saved?.occasion) && occasions.includes(saved.occasion)) setOccasion(saved.occasion);
    } catch {}
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps -- läses en gång när studion monteras
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(key, JSON.stringify({ kit, items: items.map(({ id, color, design, sent }) => ({ id, color, design, sent })), productId, tab, club: previewClub, registry: registryPick, occasion }));
    } catch {}
  }, [loaded, key, kit, items, productId, tab, previewClub, registryPick, occasion]);

  const club = role.kind === "craft" ? (role.clubs.find((c) => c.id === previewClub) ?? (registryPick?.id === previewClub ? registryPick : undefined) ?? role.clubs[0]) : undefined;
  const design = club ? clubKit(club) : kit;
  const product = nwProduct(productId) ?? products[0];
  const item = items.find((i) => i.id === product.id);
  const accent = role.kind === "craft" ? "#1B1A17" : kitAccent(kit);
  const also = ALSO.filter((id) => id !== product.id && can(id))
    .slice(0, 4)
    .flatMap((id) => nwProduct(id) ?? []);

  const pick = (id: string) => {
    setProductId(id);
    setTab("design");
  };
  const save = ({ design: d, color, preview }: StudioResult) => setItems((list) => [...list.filter((i) => i.id !== product.id), { id: product.id, color, design: d, preview }]);
  const collect = () => {
    setItems((list) => [
      ...list,
      ...[product.id, ...also.map((p) => p.id)]
        .filter((id) => !list.some((i) => i.id === id))
        .flatMap((id) => {
          const p = nwProduct(id);
          return p ? [{ id, color: p.garmentHex, design: defaultDesign(p) }] : [];
        }),
    ]);
    setOccasion(null);
    setTab("kollektion");
  };
  /** Återförsäljaren bygger kollektionen för ett tillfälle, som kunderna gör i butikens eventverktyg. */
  const fromOccasion = (id: OccasionId) => {
    setItems((list) =>
      occasionOf(id)!.products.flatMap((pid) => {
        const p = can(pid) ? nwProduct(pid) : undefined;
        return p ? [list.find((i) => i.id === pid) ?? { id: pid, color: p.garmentHex, design: defaultDesign(p) }] : [];
      }),
    );
    setOccasion(id);
    setTab("kollektion");
  };
  /** Ett mallpaket med wordmarks: paketets produkter får varsin mall i samma stil, resten av kollektionen ligger kvar. */
  const fromWordmarks = (id: string) => {
    const c = findCollection(id);
    if (!c) return;
    const made = c.items.flatMap((it) => {
      const p = can(it.product) ? nwProduct(it.product) : undefined;
      return p ? [{ id: p.id, color: p.garmentHex, design: collectionDesign(c, it.template, p) }] : [];
    });
    setItems((list) => [...list.filter((i) => !made.some((m) => m.id === i.id)), ...made]);
    setOccasion(null);
    setTab("kollektion");
  };
  const begin = occasions.length ? () => setTab("kollektion") : collect;
  const pickClub = (c: WorkspaceClub) => {
    setPreviewClub(c.id);
    if (role.kind === "craft" && !role.clubs.some((x) => x.id === c.id)) setRegistryPick(c);
  };
  const markSent = (ids: string[]) => setItems((list) => list.map((i) => (ids.includes(i.id) ? { ...i, sent: true } : i)));

  const brand = club && role.kind === "craft" ? <ClubPreview clubs={role.clubs} current={club} onPick={pickClub} /> : <BrandTools kit={kit} home={base.source.kind === "profil" ? base : undefined} onChange={setKit} />;

  const panel =
    tab === "design" ? (
      <DesignStudio
        key={product.id}
        product={product}
        initial={item?.design ?? defaultDesign(product)}
        color={item?.color ?? product.garmentHex}
        art={{ light: design.logo ?? PLACEHOLDER.light, dark: design.logoDark ?? (design.logo ? design.logo : PLACEHOLDER.dark), label: club ? "klubbens logga" : design.logo ? design.name : "Din logga" }}
        brandColor={accent}
        saveLabel={item ? "Uppdatera i kollektionen" : "Lägg i kollektionen"}
        onSave={save}
        picker={<Picker products={products} current={product.id} onPick={pick} />}
        brand={brand}
        wordmarkClub={club ? { id: club.id, name: club.name, logo: club.logo } : undefined}
        onWordmarkCollection={club ? fromWordmarks : undefined}
        aside={<Also kit={design} also={also} items={items} collectLabel={occasions.length ? "Skapa kollektion för ett event" : "Skapa kollektion"} onPick={pick} onCollect={begin} />}
        fill
      />
    ) : (
      <div>
        {tab === "kollektion" ? (
          <CollectionTab
            kit={design}
            club={club?.id}
            items={items}
            onEdit={pick}
            onRemove={(id) => setItems((list) => list.filter((i) => i.id !== id))}
            onStart={collect}
            next={{ label: dest.next, go: () => setTab(dest.id) }}
            occasions={role.kind === "shop" && occasions.length ? { offered: occasions, current: occasion, onPick: fromOccasion, slug: role.slug } : undefined}
          />
        ) : tab === "produktion" ? (
          <ProductionTab kit={design} club={club?.id} items={items} onStart={begin} />
        ) : role.kind === "klubb" ? (
          <PublishTab clubId={role.clubId} kit={kit} items={items} onStart={begin} onSent={markSent} />
        ) : role.kind === "craft" ? (
          <ClubsTab clubs={role.clubs} items={items} onStart={begin} onSent={markSent} />
        ) : role.kind === "shop" ? (
          <QuoteTab slug={role.slug} markup={role.markup} kit={kit} items={items} onStart={begin} />
        ) : (
          <ShopTab kit={kit} items={items} onStart={begin} />
        )}
      </div>
    );

  const tablist = (
    <nav role="tablist" aria-label="Studio" className={`m-filter max-w-full flex-nowrap overflow-x-auto [scrollbar-width:none] ${embedded ? "" : "order-last min-[901px]:order-none min-[901px]:mx-auto"}`}>
      {tabs.map((t, i) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`nw-tab-${t.id}`}
          aria-controls="nw-tabpanel"
          aria-selected={tab === t.id}
          tabIndex={tab === t.id ? 0 : -1}
          onClick={() => setTab(t.id)}
          onKeyDown={(e) => {
            const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
            if (to === null) return;
            e.preventDefault();
            const next = tabs[(to + tabs.length) % tabs.length];
            setTab(next.id);
            document.getElementById(`nw-tab-${next.id}`)?.focus();
          }}
          className="shrink-0 max-[480px]:px-2.5! max-[480px]:text-[13px]!"
        >
          {t.label}
          {t.id === "kollektion" && items.length ? <small className="tabular-nums">{items.length}</small> : null}
        </button>
      ))}
    </nav>
  );

  const badge = (
    <button type="button" onClick={() => setTab("design")} className="m-knapp-tyst m-liten min-w-0 max-w-full gap-2 pl-1.5" aria-label={`Varumärke: ${design.name}`}>
      <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--m-bild)] p-1 shadow-[inset_0_0_0_1px_var(--m-line)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={design.logo ?? PLACEHOLDER.light} alt="" className="max-h-full max-w-full object-contain" />
      </span>
      <span className="max-w-[180px] truncate">{club ? `Förhandsvisas med ${club.name}` : design.name}</span>
    </button>
  );

  // Designen fyller fönstret; de andra flikarna är vanliga sidor som rullar med sidan.
  const fyll = tab === "design";
  // I en dashboard har ramen redan huvudknappen (m-pill) överst; där är studions knappar svarta.
  const vars = (embedded ? { "--shop": "var(--m-ink)", "--shop-on": "var(--m-on-ink)" } : { "--shop": accent, "--shop-on": "#FFFFFF" }) as React.CSSProperties;

  // I dashboarden: på telefon ger ramen sidans kanter, på datorn samma kanter som raden överst.
  if (embedded)
    return (
      <div style={vars} className={`nw-ws nw-ws-inbaddad flex flex-col gap-[14px] min-[901px]:px-[clamp(24px,4vw,56px)] ${fyll ? "min-[901px]:h-[calc(100svh-110px)]" : ""}`}>
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 min-[901px]:flex-nowrap">
          {tablist}
          {/* Varumärket står i panelen; på telefon räcker fliken Design. */}
          <div className="ml-auto min-w-0 max-[900px]:hidden">{badge}</div>
        </div>
        <div id="nw-tabpanel" role="tabpanel" aria-labelledby={`nw-tab-${tab}`} className="min-h-0 min-w-0 flex-1">
          {panel}
        </div>
      </div>
    );

  return (
    <div style={vars} className={`nw-ws flex flex-col gap-[14px] ${fyll ? "min-[901px]:h-[calc(100svh-44px)]" : ""}`}>
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-3 min-[901px]:flex-nowrap min-[901px]:gap-6">
        <div className="flex min-w-0 shrink-0 items-center gap-1">
          <HubMarke />
          <HubSwitch active="studio" bar />
        </div>
        {tablist}
        <div className="ml-auto min-w-0 max-[900px]:hidden min-[901px]:ml-0">{badge}</div>
      </header>
      <div id="nw-tabpanel" role="tabpanel" aria-labelledby={`nw-tab-${tab}`} className="min-h-0 min-w-0 flex-1">
        {panel}
      </div>
    </div>
  );
}
