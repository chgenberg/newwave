"use client";

import { useFar } from "@/components/newwave/Behorighet";
import { GruppKort } from "@/components/newwave/mall/Grupp";
import { perKollektion, sok } from "@/components/newwave/mall/grupper";
import { Radera } from "@/components/newwave/Radera";
import { JusteraTryck } from "./JusteraTryck";
import { useEffect, useMemo, useState } from "react";
import type { ShopProductView } from "@/app/api/v1/craft/products/view";
import { Crest, fmtKr, fmtN } from "@/components/newwave/craft/parts";
import { Pil } from "@/components/newwave/craft/mall";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import { Shoplank } from "@/components/koppling/Shoplank";
import { Kryss, Punkter, Ruta, useStangRuta } from "@/components/newwave/mall/Ruta";
import { gorOmKlubben, gorOmText } from "@/components/newwave/register/gorOm";
import type { ClubProductStatus } from "@/lib/poc/types";
import { texter, valutaFor } from "@/lib/sprak";
import { type ProductOption, type SavedDesign, stockLabelOf, StockNote } from "./CollectionBuilder";
import { VariantRows } from "./VariantRows";
import { STANDARD_VARIANT, type VariantChoice } from "./variants";

/**
 * Crafts vy över en klubbs Intersport-shop: alla klubbprodukter från alla designer, med bild, titel, pris och status.
 * Craft tar bort en produkt ur shoppen (den finns kvar för ordrarna), lägger tillbaka den, lägger till en ny – design,
 * variant, artikel och färg, publicerad till just den klubben – och ändrar priset. Lagret i New Waves hubb syns per
 * produkt i dess färg ("Slut i M och L"), och en produkt som hubben tagit bort står som "Säljs inte längre".
 */

/** En rad ur klubbregistret: id, namn, län, kommun, sport, färger med komma emellan, märkets version, grundandeåret, vektor, smeknamn, ett eget märke, typ och land. */
type Row = [string, string, string, string, string, string, string, string?, string?, string?, string?, string?, string?];
/** Produkterna som skapades med äldre uppgifter om klubben än de godkända, och vad som ändrats. */
type Andrade = { ids: string[]; vad: string };
type Club = { id: string; name: string; municipality: string; sport: string; colors: string[]; logo: string; founded?: number; land?: string; text: string };
type PreviewItem = { title: string; priceSek: number; mockupUrl: string; label: string; color?: { name: string }; kind?: string; note?: string; market?: boolean; review?: { besked: string; skal?: string } };

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
const fmtEuro = (n: number) => texter("de").kr(n);
const toClub = ([id, name, , municipality, sport, colors, v, founded, , , logo, , land]: Row): Club => ({
  id,
  name,
  municipality,
  sport,
  colors: colors.split(","),
  logo: logo || (v ? `/api/v1/newwave/registry/${id}/logo.png?v=${v}` : ""),
  founded: Number(founded) || undefined,
  land,
  text: fold(`${name} ${municipality} ${sport}`),
});

async function call<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Något gick fel.");
  return json;
}

const small = (url: string) => url.replace("&s=800", "&s=480");
const STATUS_LABEL: Record<ClubProductStatus, string> = { publicerad: "I shoppen", borttagen: "Borttagen", utkast: "Utkast" };
const STATUS_MARKE: Record<ClubProductStatus, string> = { publicerad: "m-gron", borttagen: "m-gra", utkast: "m-gul" };
const ORDER: Record<ClubProductStatus, number> = { publicerad: 0, utkast: 1, borttagen: 2 };
/** Kolumnerna på datorn: bilden, produkten, läget, priset och knappen. Fasta bredder, eftersom varje rad är ett eget rutnät. */
const KOLUMNER = "md:grid-cols-[56px_minmax(0,1fr)_140px_180px_124px]";

export function ShopEditor({ initialClub, designs, products, catalogNote, halsduk }: { initialClub: string; designs: SavedDesign[]; products: ProductOption[]; catalogNote?: string; /** Bolaget har slagit på halsduken i flödet. */ halsduk?: boolean }) {
  const [clubs, setClubs] = useState<Club[] | null>(null);
  const [q, setQ] = useState("");
  const [clubId, setClubId] = useState(initialClub);
  const [items, setItems] = useState<ShopProductView[] | null>(null);
  const [andrade, setAndrade] = useState<Andrade | null>(null);
  const [omgang, setOmgang] = useState(0);
  /** Namnet på en klubb som avvisats i registret: den går inte att välja, men dess shop går att tömma. */
  const [avvisad, setAvvisad] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [pq, setPq] = useState("");
  const [lagval, setLage] = useState<ClubProductStatus | null>(null);
  const [oppna, setOppna] = useState<Record<string, boolean>>({});
  const far = useFar();

  useEffect(() => {
    let live = true;
    fetch("/api/v1/craft/clubs")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((json: { clubs: Row[] }) => live && setClubs(json.clubs.map(toClub)))
      .catch(() => live && setClubs([]));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!clubId) return;
    let live = true;
    fetch(`/api/v1/craft/products?clubId=${encodeURIComponent(clubId)}`)
      .then(async (r) => {
        const json = (await r.json().catch(() => ({}))) as { products?: ShopProductView[]; andrade?: Andrade; avvisad?: string; error?: string };
        if (!r.ok || !json.products) throw new Error(json.error ?? "Kunde inte läsa klubbens produkter.");
        return json;
      })
      .then((json) => {
        if (!live) return;
        setItems(json.products!);
        setAndrade(json.andrade?.ids.length ? json.andrade : null);
        setAvvisad(json.avvisad ?? "");
      })
      .catch((e) => live && setLoadError(e instanceof Error ? e.message : "Kunde inte läsa klubbens produkter."));
    return () => {
      live = false;
    };
  }, [clubId, omgang]);

  const club = useMemo(() => clubs?.find((c) => c.id === clubId), [clubs, clubId]);
  // Klubbar i Tyskland har sitt pris i euro, satt här; kronor räknas aldrig om.
  const euro = valutaFor(club?.land) === "EUR";
  const pick = (id: string) => {
    setClubId(id);
    setItems(null);
    setAndrade(null);
    setAvvisad("");
    setLoadError("");
    setMessage("");
    setPq("");
    setLage(null);
    setOppna({});
    // Bara adressen: klubbens produkter hämtas här, så sidan behöver inte ritas om på servern.
    window.history.replaceState(null, "", id ? `/newwave/craft/shoppar?klubb=${encodeURIComponent(id)}` : "/newwave/craft/shoppar");
  };
  const replace = (p: ShopProductView) => setItems((list) => (list?.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [p, ...(list ?? [])]));
  // Trycket på en produkt (krav 3.3): storleken och platsen inom New Waves yta.
  const [justera, setJustera] = useState<ShopProductView | null>(null);

  const patch = async (p: ShopProductView, body: { status?: "publicerad" | "borttagen"; priceSek?: number | null; priceEur?: number | null }, done: string) => {
    setBusy(p.id);
    setMessage("");
    try {
      const res = await call<{ product: ShopProductView }>(`/api/v1/craft/products/${p.id}`, "PATCH", body);
      replace(res.product);
      setPrices((m) => {
        const { [p.id]: _drop, ...rest } = m;
        void _drop;
        return rest;
      });
      setMessage(done);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Kunde inte ändra produkten.");
    } finally {
      setBusy(null);
    }
  };
  /** Produkterna görs om med klubbens nya uppgifter och ligger kvar i shoppen. */
  const gorOm = async () => {
    setBusy("gor-om");
    setMessage("");
    try {
      setMessage(gorOmText(await gorOmKlubben(clubId, (klara, av) => setMessage(`${fmtN(klara)} av ${fmtN(av)}`))));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Produkterna gick inte att göra om.");
    } finally {
      // Också efter ett avbrott: det som hann göras om visas.
      setOmgang((n) => n + 1);
      setBusy(null);
    }
  };
  const savePrice = (p: ShopProductView) => {
    const raw = prices[p.id];
    if (raw === undefined) return;
    if (euro) {
      const e = raw.trim() ? Math.round(Number(raw.replace(/[\s€]/g, "").replace(",", ".")) * 100) / 100 : null;
      if (e !== null && (!Number.isFinite(e) || e <= 0)) return setMessage("Priset ska vara ett belopp i euro.");
      if (e === p.priceEur) return;
      return void patch(p, { priceEur: e }, e === null ? `${p.title} visas utan pris.` : `${p.title} kostar nu ${fmtEuro(e)}.`);
    }
    const n = Math.round(Number(raw.replace(/\s/g, "").replace(",", ".")));
    if (!Number.isFinite(n) || n <= 0) return setMessage("Priset ska vara ett belopp i hela kronor.");
    if (n === p.priceSek) return;
    void patch(p, { priceSek: n }, `${p.title} kostar nu ${fmtKr(n)}.`);
  };

  if (!clubId || (clubs?.length && !club && !avvisad && (items || loadError))) {
    const words = fold(q).split(/\s+/).filter(Boolean);
    const hits = (clubs ?? []).filter((c) => words.every((w) => c.text.includes(w))).slice(0, 24);
    return (
      <>
        <div className="m-verktyg">
          <SearchBox value={q} onChange={setQ} placeholder={clubs?.length ? `Sök bland ${fmtN(clubs.length)} klubbar` : "Sök klubb, ort eller sport"} mall />
        </div>
        {clubId && clubs && !club ? (
          <p role="alert" className="m-fel">
            Klubben finns inte i klubbregistret.
          </p>
        ) : null}
        {!clubs ? (
          <p className="m-dam m-vanta w-fit pb-2">Läser klubbregistret…</p>
        ) : words.length ? (
          <section className="m-kort m-lista">
            {hits.length ? (
              <ul>
                {hits.map((c, i) => (
                  <li key={c.id} className={i ? "" : "[&>button]:border-t-0"}>
                    <button type="button" onClick={() => pick(c.id)} className="m-rad m-rad-klick grid-cols-[34px_minmax(0,1fr)_36px]">
                      <Crest name={c.name} logo={c.logo} colors={[c.colors[0], c.colors[1] ?? "#FFFFFF"]} size={34} />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{c.name}</span>
                        <span className="m-dam block truncate">{[c.municipality, c.sport].filter(Boolean).join(" · ")}</span>
                      </span>
                      <Pil />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-tomt border-t-0">Inga klubbar matchar.</p>
            )}
          </section>
        ) : null}
      </>
    );
  }

  // Per kollektion, den senast tillagda först; det som ligger i shoppen först i varje. Listan kommer med det nyaste överst.
  const lagen = (["publicerad", "utkast", "borttagen"] as const).filter((l) => items?.some((p) => p.status === l));
  const lage = lagen.length > 1 && lagval && lagen.includes(lagval) ? lagval : null;
  const grupper = perKollektion(sok((items ?? []).filter((p) => !lage || p.status === lage), pq, (p) => [p.title, p.designName, p.productName, p.sku, p.color?.name, p.label])).map((g) => ({
    ...g,
    rader: [...g.rader].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.title.localeCompare(b.title, "sv")),
  }));
  // Några få produkter står öppna; med fler är den senaste kollektionen öppen. En sökning visar allt som matchar.
  const arOppen = (id: string) => (pq.trim() ? true : (oppna[id] ?? ((items?.length ?? 0) <= 14 || id === items?.[0]?.designId)));
  const live = (items ?? []).filter((p) => p.status === "publicerad").length;
  const removed = (items ?? []).filter((p) => p.status === "borttagen").length;

  return (
    <>
      <section className="m-kort flex flex-wrap items-center gap-4 p-5 sm:px-6">
        <Crest name={(club?.name ?? avvisad) || clubId} logo={club?.logo} colors={[club?.colors[0] ?? "#111111", club?.colors[1] ?? "#FFFFFF"]} size={48} />
        <div className="min-w-0 flex-1">
          <h2 className="m-rubrik2 text-[20px]">
            <span className="block truncate">{(club?.name ?? avvisad) || (clubs ? clubId : "")}</span>
          </h2>
          <div className="m-dam truncate">
            {[avvisad ? "Avvisad i registret" : "", club?.municipality, club?.sport, items ? `${fmtN(live)} i shoppen${removed ? `, ${fmtN(removed)} borttagna` : ""}` : ""].filter(Boolean).join(" · ")}
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {/* Nya produkter läggs bara på New Waves plagg när sortimentet är hämtat: platshållarna har inga tryckytor och ingen bildgranskning, och halsduken är med när bolaget slagit på den (lib/halsduk/lage.ts). */}
          {!far.hinder.shoppar && !avvisad ? <AddProduct
            clubId={clubId}
            designs={designs}
            products={products.some((p) => p.nwg) ? products.filter((p) => p.nwg || p.egen || (halsduk && p.kind === "halsduk")) : products}
            catalogNote={catalogNote}
            sample={club ? { name: club.name, municipality: club.municipality, sport: club.sport, founded: club.founded } : undefined}
            euro={euro}
            onAdded={(p, existed) => {
              replace(p);
              setMessage(existed === "publicerad" ? `${p.title} fanns redan i shoppen och har uppdaterats.` : existed ? `${p.title} är tillbaka i shoppen.` : `${p.title} är tillagd i shoppen.`);
            }}
          /> : null}
          <Shoplank clubId={clubId} className="m-knapp-tyst m-liten">
            Öppna shoppen ↗
          </Shoplank>
          <button type="button" onClick={() => pick("")} className="m-knapp-tyst m-liten">
            Byt klubb
          </button>
          <Ruta knapp={{ label: <Punkter />, className: "m-rund", aria: "Fler val för klubben" }} titel={(club?.name ?? avvisad) || clubId}>
            <Radera omfang={{ typ: "klubb", clubId }} etikett="Radera föreningens material" onKlar={() => pick(clubId)} />
          </Ruta>
        </div>
      </section>

      {andrade ? (
        <section className="m-kort flex flex-wrap items-center justify-between gap-3 px-6 py-4" data-andrade={andrade.ids.length}>
          <p className="text-[14px]">
            <b>Klubbens uppgifter har ändrats</b> <span className="m-dam">· {andrade.vad}</span>
          </p>
          {far.publicera ? (
            <button type="button" className="m-knapp m-liten" disabled={busy !== null} onClick={gorOm}>
              {busy === "gor-om" ? "Gör om…" : `Gör om ${fmtN(andrade.ids.length)} ${andrade.ids.length === 1 ? "produkt" : "produkter"}`}
            </button>
          ) : null}
        </section>
      ) : null}

      {message ? (
        <p className="text-[14px] font-semibold" role="status">
          {message}
        </p>
      ) : null}

      {loadError ? <p className="m-kort m-fel px-6 py-5">{loadError}</p> : null}
      {!items && !loadError ? <p className="m-kort m-tomt m-vanta border-t-0">Läser shoppen…</p> : null}
      {items && !items.length ? <p className="m-kort m-tomt border-t-0">Inga produkter än.</p> : null}
      {items?.length ? (
        <div className="m-verktyg">
          <div className="flex min-w-[240px] flex-1">
            <SearchBox mall value={pq} onChange={setPq} placeholder={`Sök bland ${fmtN(items.length)} ${items.length === 1 ? "produkt" : "produkter"}`} />
          </div>
          {lagen.length > 1 ? (
            <div className="m-filter" role="group" aria-label="Läge">
              <button type="button" aria-pressed={!lage} onClick={() => setLage(null)}>
                Alla <small>{fmtN(items.length)}</small>
              </button>
              {lagen.map((l) => (
                <button key={l} type="button" aria-pressed={lage === l} onClick={() => setLage(l)}>
                  {STATUS_LABEL[l]} <small>{fmtN(items.filter((p) => p.status === l).length)}</small>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {grupper.map((g) => (
        <GruppKort key={g.id} namn={g.namn} antal={`${fmtN(g.rader.length)} ${g.rader.length === 1 ? "produkt" : "produkter"}`} oppen={arOppen(g.id)} onVaxla={() => setOppna((o) => ({ ...o, [g.id]: !arOppen(g.id) }))}>
          <ul>
            {g.rader.map((p) => {
            const gone = p.status !== "publicerad";
            const price = prices[p.id] ?? (euro ? (p.priceEur === null ? "" : p.priceEur.toFixed(2).replace(".", ",")) : p.priceSek > 0 ? String(p.priceSek) : "");
            // Produkten i katalogen som säljs nu; saknas den har hubben tagit bort den (eller katalogen bytt källa).
            const option = products.find((o) => o.sku === p.sku);
            const stock = option ? stockLabelOf(option, p.color) : null;
            return (
              <li key={p.id} className={`m-rad grid-cols-[56px_minmax(0,1fr)_auto] gap-x-4 gap-y-2 py-3 ${KOLUMNER}`}>
                <span className={`m-bild h-14 w-14 shadow-[inset_0_0_0_1px_var(--m-line)] ${gone ? "opacity-50" : ""}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- mockup ritad av servern */}
                  {p.mockupUrl ? <img src={small(p.mockupUrl)} alt="" loading="lazy" /> : null}
                </span>
                <span className="min-w-0">
                  <span className={`block truncate font-semibold ${gone ? "text-[var(--m-muted)]" : ""}`}>{p.title}</span>
                  <span className="m-dam block truncate">{[p.color?.name, p.orders ? `${fmtN(p.orders)} ${p.orders === 1 ? "order" : "ordrar"}` : ""].filter(Boolean).join(" · ")}</span>
                  {stock ? <StockNote label={stock} className="block truncate text-[12.5px] font-semibold" /> : null}
                </span>
                {/* Telefonen: läget och priset på samma rad under namnet; på datorn var sin kolumn (contents). */}
                <span className="col-span-2 col-start-2 row-start-2 flex flex-wrap items-center gap-x-3 gap-y-2 md:contents">
                  <span className="flex flex-wrap gap-1.5 md:col-start-3 md:row-start-1">
                    {option || p.status !== "publicerad" ? <span className={`m-marke ${STATUS_MARKE[p.status]}`}>{STATUS_LABEL[p.status]}</span> : null}
                    {!option ? <span className="m-marke m-rod">Säljs inte längre</span> : null}
                    {!gone && andrade?.ids.includes(p.id) ? <span className="m-marke m-orange">Gamla uppgifter</span> : null}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 md:col-start-4 md:row-start-1">
                    {p.tryck && !gone && far.publicera ? (
                      <button type="button" className="m-knapp-tyst m-liten" disabled={busy === p.id} onClick={() => setJustera(p)} data-justera={p.id}>
                        Trycket
                      </button>
                    ) : null}
                    {/* New Wave sätter priset på sina blankplagg: där finns inget att ändra. En egen produkt utan pris får det här. Ett pris i euro finns bara om det skrivs här. */}
                    <label className={euro || p.priceSek > 0 || p.customPrice || option?.egen ? "flex items-center gap-1.5" : "hidden"}>
                      <span className="sr-only">Pris{euro ? " i euro" : ""} för {p.title}</span>
                      <input
                        value={price}
                        inputMode={euro ? "decimal" : "numeric"}
                        placeholder={euro || p.priceSek <= 0 ? "–" : undefined}
                        onChange={(e) => setPrices((m) => ({ ...m, [p.id]: e.target.value }))}
                        onBlur={() => savePrice(p)}
                        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
                        disabled={!far.publicera || busy === p.id}
                        className="m-in min-h-9 w-[84px] px-3 text-right tabular-nums"
                      />
                      <span className="m-dam">{euro ? "€" : "kr"}</span>
                    </label>
                    {far.publicera && !euro && p.customPrice && p.catalogPriceSek ? (
                      <button type="button" disabled={busy === p.id} onClick={() => patch(p, { priceSek: null }, `${p.title} kostar nu katalogpriset, ${fmtKr(p.catalogPriceSek!)}.`)} className="m-lank m-dam text-[12.5px] underline underline-offset-4">
                        Katalogpris {fmtKr(p.catalogPriceSek)}
                      </button>
                    ) : null}
                  </span>
                </span>
                <span className="col-start-3 row-start-1 justify-self-end md:col-start-5">
                  {!far.publicera || (gone && far.hinder.shoppar) ? null : gone ? (
                    <button
                      type="button"
                      disabled={busy === p.id || !option}
                      title={option ? undefined : "Artikeln säljs inte längre och syns inte i shoppen"}
                      onClick={() => patch(p, { status: "publicerad" }, `${p.title} är tillbaka i shoppen.`)}
                      className="m-knapp-tyst m-liten"
                    >
                      {p.status === "utkast" ? "Publicera" : "Lägg tillbaka"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy === p.id}
                      onClick={() => patch(p, { status: "borttagen" }, `${p.title} är borttagen ur shoppen${p.orders ? ` – ${p.orders === 1 ? "ordern" : `de ${fmtN(p.orders)} ordrarna`} med den påverkas inte` : ""}.`)}
                      className="m-rund m-kryss disabled:opacity-50"
                      aria-label={`Ta bort ${p.title} ur shoppen`}
                      title="Ta bort ur shoppen"
                    >
                      <Kryss />
                    </button>
                  )}
                </span>
              </li>
            );
            })}
          </ul>
        </GruppKort>
      ))}
      {items?.length && !grupper.length ? <p className="m-kort m-tomt border-t-0">Inga produkter matchar.</p> : null}
      <JusteraTryck
        produkt={justera}
        onStang={() => setJustera(null)}
        onSparad={(p) => {
          replace(p);
          setJustera(null);
          setMessage(`Trycket på ${p.title} är sparat.`);
        }}
      />
    </>
  );
}

/** Lägg till en produkt i klubbens shop: design, variant, artikel och färg – förhandsvisad och publicerad till klubben. */
function AddProduct({
  clubId,
  designs,
  products,
  catalogNote,
  sample,
  euro,
  onAdded,
}: {
  clubId: string;
  designs: SavedDesign[];
  products: ProductOption[];
  catalogNote?: string;
  sample?: { name: string; municipality?: string; sport?: string; founded?: number };
  /** Klubben har sina priser i euro: katalogens kronor visas inte. */
  euro?: boolean;
  onAdded: (p: ShopProductView, existed: ClubProductStatus | null) => void;
}) {
  // Utan en design finns inget att lägga till: knappen står kvar, avstängd.
  if (!designs.length)
    return (
      <button type="button" disabled title="Gör en design i Klubbkollektion först." className="m-knapp m-liten">
        Lägg till produkt
      </button>
    );
  return (
    <Ruta knapp={{ label: "Lägg till produkt", className: "m-knapp m-liten" }} titel="Lägg till produkt" bred>
      <AddProductForm clubId={clubId} designs={designs} products={products} catalogNote={catalogNote} sample={sample} euro={euro} onAdded={onAdded} />
    </Ruta>
  );
}

/** Formuläret i rutan: design, variant, artikel och färg, med förhandsbilden. */
function AddProductForm({
  clubId,
  designs,
  products,
  catalogNote,
  sample,
  euro,
  onAdded,
}: {
  clubId: string;
  designs: SavedDesign[];
  products: ProductOption[];
  catalogNote?: string;
  sample?: { name: string; municipality?: string; sport?: string; founded?: number };
  /** Klubben har sina priser i euro: katalogens kronor visas inte. */
  euro?: boolean;
  onAdded: (p: ShopProductView, existed: ClubProductStatus | null) => void;
}) {
  const stang = useStangRuta();
  const [designId, setDesignId] = useState(designs[0]?.id ?? "");
  const [variant, setVariant] = useState<VariantChoice[]>([STANDARD_VARIANT]);
  const [sku, setSku] = useState(products[0]?.sku ?? "");
  const [color, setColor] = useState("auto");
  const [preview, setPreview] = useState<{ key: string; item: PreviewItem | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const design = designs.find((d) => d.id === designId);
  const product = products.find((p) => p.sku === sku);
  // Lagret för den valda färgen, eller alla färger ihop när färgen väljs automatiskt.
  const stock = product ? stockLabelOf(product, /^#/.test(color) ? { hex: color, name: product.colorOptions?.find((c) => c.hex === color)?.name } : null) : null;
  const wordmark = design?.type === "ordmall";
  const body = design && product ? { clubId, designId, sku, color: product.kind === "plagg" ? color : undefined, variant: wordmark ? variant[0] : undefined } : null;
  // Förhandsbilden ritas medan formuläret syns (det syns bara när rutan är öppen).
  const key = body ? JSON.stringify(body) : "";

  useEffect(() => {
    if (!key) return;
    const b = JSON.parse(key) as NonNullable<typeof body>;
    let live = true;
    const t = setTimeout(() => {
      call<{ items: PreviewItem[] }>("/api/v1/craft/preview", "POST", {
        designId: b.designId,
        clubIds: [b.clubId],
        skus: [b.sku],
        ...(b.color && b.color !== "auto" ? { colors: { [b.sku]: b.color } } : {}),
        ...(b.variant ? { variants: { [b.clubId]: [b.variant] } } : {}),
      })
        .then((r) => live && setPreview({ key, item: r.items[0] ?? null }))
        .catch(() => live && setPreview({ key, item: null }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key]);

  const add = async () => {
    if (!body) return;
    setSaving(true);
    setError("");
    try {
      const res = await call<{ product: ShopProductView; existed: ClubProductStatus | null }>("/api/v1/craft/products", "POST", body);
      onAdded(res.product, res.existed);
      stang();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte lägga till produkten.");
    } finally {
      setSaving(false);
    }
  };

  const item = preview?.key === key ? preview.item : undefined;
  return (
    <div className="grid gap-5">
      <div className="m-bild aspect-square w-full max-w-[260px] justify-self-center shadow-[inset_0_0_0_1px_var(--m-line)] sm:justify-self-start">
        {item?.mockupUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element -- mockup ritad av servern */
          <img src={small(item.mockupUrl)} alt={item.title} />
        ) : (
          <span className={`m-dam px-4 text-center ${item === null ? "" : "m-vanta"}`}>{item === null ? "Ingen förhandsbild" : "Ritar…"}</span>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="m-falt min-w-0">
          <label htmlFor="ny-produkt-design">Design</label>
          <select id="ny-produkt-design" value={designId} onChange={(e) => setDesignId(e.target.value)}>
            {designs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.type === "fil" ? "egen fil" : "ordmall"})
              </option>
            ))}
          </select>
        </div>
        <div className="m-falt min-w-0">
          <label htmlFor="ny-produkt-artikel">Artikel</label>
          <select
            id="ny-produkt-artikel"
            value={sku}
            onChange={(e) => {
              setSku(e.target.value);
              setColor("auto");
            }}
          >
            {products.map((p) => {
              const stock = stockLabelOf(p);
              return (
                <option key={p.sku} value={p.sku}>
                  {p.name}{p.priceSek > 0 && !euro ? ` · ${p.priceSek} kr` : ""}{stock ? ` · ${stock.text.charAt(0).toLowerCase()}${stock.text.slice(1)}` : ""}
                </option>
              );
            })}
          </select>
        </div>
      </div>
      {stock ? (
        <p className="m-dam -mt-2">
          Lager{/^#/.test(color) ? " i färgen" : ""}: <StockNote label={stock} className="font-semibold" />
        </p>
      ) : null}
      {product?.kind === "plagg" ? (
        <div className="m-falt">
          <span className="m-falt-namn">Färg</span>
          <div className="m-val" role="group" aria-label="Plaggets färg">
            {[{ value: "auto", name: "Automatiskt" }, ...(product.colorOptions ?? []).map((c) => ({ value: c.hex, name: c.name, hex: c.hex })), ...(product.clubColor ? [{ value: "klubb", name: "Klubbens mörkaste färg" }] : [])].map((c) => (
              <button key={c.value} type="button" onClick={() => setColor(c.value)} aria-pressed={color === c.value} className="gap-2">
                {"hex" in c ? <span className="h-3 w-3 rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: c.hex }} aria-hidden /> : null}
                {c.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {wordmark ? (
        <div className="m-falt">
          <span className="m-falt-namn">Texterna</span>
          <VariantRows value={variant} onChange={setVariant} sample={sample} max={1} />
        </div>
      ) : null}
      <div className="grid gap-2">
        <button type="button" disabled={!body || saving || (item?.kind === "halsduk" && item.review?.besked === "stoppad")} onClick={add} className="m-knapp m-bred">
          {saving ? "Lägger till…" : "Lägg till i shoppen"}
        </button>
        {item ? (
          <div className="m-dam truncate text-center">
            {item.title}{item.priceSek > 0 && !euro ? ` · ${fmtKr(item.priceSek)}` : ""}
            {item.color ? ` · ${item.color.name}` : ""}
          </div>
        ) : null}
        {item?.kind === "halsduk" && item.review?.besked === "stoppad" ? <p className="m-fel text-center">Går inte att sticka. {item.review.skal}</p> : item?.note ? <p className="m-dam text-center">{item.note}</p> : null}
        {item?.market ? <p className="text-center text-[13.5px] font-semibold text-[var(--m-orange)]">Märket syns dåligt i klubbens egna garner.</p> : null}
        {error ? <p className="m-fel">{error}</p> : null}
      </div>
      {catalogNote ? <p className="m-dam border-t border-[var(--m-line)] pt-4 text-[12.5px]">Katalogen: {catalogNote}.</p> : null}
    </div>
  );
}
