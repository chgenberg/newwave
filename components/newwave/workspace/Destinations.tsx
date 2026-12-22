"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Shoplank } from "@/components/koppling/Shoplank";
import { type BrandKit, isOwnKit } from "@/lib/newwave/brandKit";
import type { ClubItem } from "@/lib/newwave/clubRegistry";
import { registryAsset } from "@/lib/newwave/clubAssets";
import { type NwProduct, nwProduct } from "@/lib/newwave/catalog";
import { designSummary } from "@/lib/newwave/marking";
import { photoMockup } from "@/lib/newwave/photoMockup";
import { logoFor, priceLine, type QuoteLineInput, sek, splitSizes } from "@/lib/newwave/reseller";
import { call, upload } from "../shop/api";
import { PLACEHOLDER } from "../shop/cart";
import { ProductMock } from "../shop/ProductMock";
import type { WorkspaceClub } from "./roles";
import { Kort, Sidhuvud } from "../mall/Sidhuvud";
import { Empty, GHOST, type Item, logoOf, PAGE, SOLID, wordmarkLogos } from "./Tabs";

/** Loggan som trycks på produkten: designens egen, annars varumärkets, annars platshållaren. */
const printLogos = (kit: BrandKit, item: Item) => {
  const { logo, logoDark } = logoOf(kit, item.design);
  return { logo, logoDark: logoDark ?? undefined };
};

/** Bilden som följer med produkten: studions egen bild, annars loggan på produktfotot. Laddas upp som fil. */
async function itemImage(item: Item, kit: BrandKit) {
  const p = nwProduct(item.id)!;
  const logos = printLogos(kit, item);
  return upload(item.preview ?? (await photoMockup(p, logoFor(p, logos) ?? logos.logo, p.dark, item.design.zone)));
}

/** Kör ett steg per produkt och visar hur långt det kommit. */
function useSteps() {
  const [state, setState] = useState<{ busy: boolean; done: number; total: number; error: string }>({ busy: false, done: 0, total: 0, error: "" });
  const run = async <T,>(list: Item[], step: (i: Item) => Promise<T>) => {
    setState({ busy: true, done: 0, total: list.length, error: "" });
    const out: T[] = [];
    try {
      for (const i of list) {
        out.push(await step(i));
        setState((s) => ({ ...s, done: s.done + 1 }));
      }
      return out;
    } catch (e) {
      setState((s) => ({ ...s, error: e instanceof Error ? e.message : "Något gick fel." }));
      return null;
    } finally {
      setState((s) => ({ ...s, busy: false }));
    }
  };
  return { ...state, run, fail: (error: string) => setState((s) => ({ ...s, error })) };
}

function Row({ item, kit, children }: { item: Item; kit: BrandKit; children?: React.ReactNode }) {
  const p = nwProduct(item.id);
  if (!p) return null;
  return (
    <li className="m-rad grid-cols-[56px_minmax(0,1fr)_auto] py-3">
      {item.preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.preview} alt="" className="h-14 w-14 rounded-[var(--m-r-sm)] bg-[var(--m-bild)] object-contain shadow-[inset_0_0_0_1px_var(--m-line)]" />
      ) : (
        <ProductMock product={p} {...printLogos(kit, item)} zone={item.design.zone} className="h-14 w-14 rounded-[var(--m-r-sm)] bg-[var(--m-bild)]! shadow-[inset_0_0_0_1px_var(--m-line)]" />
      )}
      <span className="min-w-0">
        <span className="block truncate text-[14.5px] font-semibold">{p.name}</span>
        <span className="m-dam block truncate">{designSummary(p, item.design)}</span>
      </span>
      <span className="flex items-center gap-3">{children}</span>
    </li>
  );
}

/** Beskedet efter att något skickats: rubriken, en rad om det behövs, och vägarna vidare. */
function Done({ title, text, children }: { title: string; text?: string; children: React.ReactNode }) {
  return (
    <div role="status" className="m-kort grid gap-4 px-6 py-5">
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--m-gron-bg)] text-[var(--m-gron)]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <p className="m-rubrik2">{title}</p>
      </div>
      {text ? <p className="m-dam max-w-[60ch]">{text}</p> : null}
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

const progress = (s: { busy: boolean; done: number; total: number }, verb: string) => (s.busy ? `${verb} ${Math.min(s.done + 1, s.total)} av ${s.total}…` : null);

// --- Klubben -------------------------------------------------------------------------------------

/** Klubben lägger ut kollektionen i sin butik hos Intersport. Allt trycks på beställning. */
export function PublishTab({ clubId, kit, items, onStart, onSent }: { clubId: string; kit: BrandKit; items: Item[]; onStart: () => void; onSent: (ids: string[]) => void }) {
  const steps = useSteps();
  const [published, setPublished] = useState(0);
  const todo = items.filter((i) => !i.sent);

  const publish = async () => {
    const done = await steps.run(todo, async (i) => {
      const mockupUrl = await itemImage(i, kit);
      await call("/api/v1/newwave/designs", { target: { kind: "new-shop", clubId }, productId: i.id, art: kit.logo, design: i.design, color: i.color, mockupUrl });
      return i.id;
    });
    if (done) {
      onSent(done);
      setPublished(done.length);
    }
  };

  return (
    <div className={PAGE}>
      <Sidhuvud oga={kit.name} titel="Butiken" />
      {items.length ? (
        <>
          <Kort>
            <ul>
              {items.map((i) => (
                <Row key={i.id} item={i} kit={kit}>
                  <span className={`m-marke ${i.sent ? "m-gron" : "m-gra"}`}>{i.sent ? "I butiken" : "Ny"}</span>
                </Row>
              ))}
            </ul>
          </Kort>
          {published ? (
            <Done title={`${published} ${published === 1 ? "produkt" : "produkter"} ligger nu i butiken`}>
              <Link href="/newwave/klubb/webshop" className={SOLID}>
                Se butiken
              </Link>
              <Shoplank clubId={clubId} className={GHOST}>
                Så ser det ut hos Intersport
              </Shoplank>
            </Done>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={publish} disabled={steps.busy || !todo.length} className={`${SOLID} ${steps.busy ? "m-vanta" : ""}`}>
                {progress(steps, "Lägger ut") ?? (todo.length ? `Lägg ut ${todo.length} ${todo.length === 1 ? "produkt" : "produkter"} i butiken` : "Allt ligger i butiken")}
              </button>
              {steps.error ? (
                <p role="alert" className="m-fel">
                  {steps.error}
                </p>
              ) : null}
            </div>
          )}
        </>
      ) : (
        <Empty onStart={onStart} />
      )}
    </div>
  );
}

// --- Craft ---------------------------------------------------------------------------------------

/** En klubb i klubbregistret som förhandsvisning: skrapat klubbmärke och profilfärger. */
const registryClub = (c: ClubItem): WorkspaceClub & { onDark?: boolean } => {
  const logo = registryAsset(c.id, c.at, "logo.png");
  return { id: c.id, name: c.name, city: c.municipality, logo, logoDark: logo, colors: c.colors?.length ? c.colors.slice(0, 4) : ["#111111"], live: false, onDark: c.onDark };
};

/** Läser tillbaka en sparad registerklubb; loggan måste peka på registrets egen fil. */
export function readRegistryClub(raw: unknown): WorkspaceClub | null {
  const r = raw as Partial<WorkspaceClub> | null;
  if (!r || typeof r.id !== "string" || !/^[a-z0-9-]{1,80}$/.test(r.id) || typeof r.name !== "string" || typeof r.logo !== "string" || !r.logo.startsWith(`/api/v1/newwave/registry/${r.id}/logo.png`)) return null;
  const colors = Array.isArray(r.colors) ? r.colors.filter((x): x is string => typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x)).slice(0, 4) : [];
  return { id: r.id, name: r.name.slice(0, 120), city: typeof r.city === "string" ? r.city.slice(0, 80) : "", logo: r.logo, logoDark: r.logo, colors: colors.length ? colors : ["#111111"], live: false };
}

function ClubButton({ club, dark, active, onClick }: { club: WorkspaceClub; dark?: boolean; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className="flex w-full items-center gap-2 rounded-[var(--m-r-sm)] bg-[var(--m-surface)] p-2 text-left shadow-[inset_0_0_0_1px_var(--m-line)] transition-shadow hover:shadow-[inset_0_0_0_1px_var(--m-line-2)] aria-pressed:shadow-[inset_0_0_0_2px_var(--m-ink)]">
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full p-1 ${dark ? "bg-[var(--m-stor-bg)]" : "bg-[var(--m-tint)]"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={club.logo} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
      </span>
      <span className="min-w-0 truncate text-[12.5px] font-semibold">{club.name}</span>
    </button>
  );
}

const STEP = 40;

/** Alla klubbar i klubbregistret som har klubbmärke; listan växer medan skrapningen pågår. */
function AllClubs({ current, skip, onPick }: { current: string; skip: WorkspaceClub[]; onPick: (c: WorkspaceClub) => void }) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(STEP);
  const [page, setPage] = useState<{ total: number; items: ClubItem[] } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  useEffect(() => {
    let live = true;
    const p = new URLSearchParams({ sort: q ? "name" : "size", limit: String(limit) });
    if (q) p.set("q", q);
    fetch(`/api/v1/newwave/registry?${p}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => live && body && setPage(body))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [q, limit]);

  const names = new Set(skip.map((c) => c.name.toLowerCase()));
  const items = page?.items.filter((c) => !names.has(c.name.toLowerCase())) ?? [];
  return (
    <div className="mt-3">
      <label className="m-sok w-full! focus-within:w-full!">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4 4" />
        </svg>
        <span className="sr-only">Sök klubb</span>
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setLimit(STEP);
          }}
          placeholder="Sök klubb eller ort"
        />
      </label>
      <p className="m-oga-utan mt-3">{page ? `${new Intl.NumberFormat("sv-SE").format(page.total)} klubbar` : "Hämtar klubbar…"}</p>
      <ul className="mt-2 grid grid-cols-2 gap-2">
        {items.map((c) => {
          const club = registryClub(c);
          return (
            <li key={c.id}>
              <ClubButton club={club} dark={club.onDark} active={c.id === current} onClick={() => onPick(club)} />
            </li>
          );
        })}
      </ul>
      {page && page.items.length < page.total ? (
        <button type="button" onClick={() => setLimit((l) => l + STEP)} className="m-knapp-tyst m-liten mt-2 w-full">
          Visa fler
        </button>
      ) : null}
      {page && !page.total ? <p className="m-dam py-3">Ingen klubb med logga matchar sökningen än.</p> : null}
    </div>
  );
}

/** Craft väljer vilken klubb studion förhandsvisar med; varje klubb får ändå sin egen logga. */
export function ClubPreview({ clubs, current, onPick }: { clubs: WorkspaceClub[]; current: WorkspaceClub; onPick: (c: WorkspaceClub) => void }) {
  const [all, setAll] = useState(false);
  const list = all || clubs.some((c) => c.id === current.id) ? clubs : [current, ...clubs];
  return (
    <div>
      <p className="drawer-label">Förhandsvisa med</p>
      <ul className="grid grid-cols-2 gap-2">
        {list.map((c) => (
          <li key={c.id}>
            <ClubButton club={c} active={c.id === current.id} onClick={() => onPick(c)} />
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className="m-knapp-tyst m-liten mt-2 w-full gap-1.5">
        {all ? "Dölj alla klubbar" : "Visa alla klubbar"}
        <span aria-hidden className={`transition-transform ${all ? "rotate-180" : ""}`}>
          ↓
        </span>
      </button>
      {all ? <AllClubs current={current.id} skip={clubs} onPick={onPick} /> : null}
    </div>
  );
}

/** Samma kollektion på varje klubbs produkter; Craft väljer klubbar och skickar ut den som en kampanj. */
export function ClubsTab({ clubs, items, onStart, onSent }: { clubs: WorkspaceClub[]; items: Item[]; onStart: () => void; onSent: (ids: string[]) => void }) {
  const [picked, setPicked] = useState(() => new Set(clubs.map((c) => c.id)));
  const [show, setShow] = useState(items[0]?.id);
  const names = items.flatMap((i) => nwProduct(i.id)?.name.split(",")[0] ?? []);
  const [title, setTitle] = useState("Ny kollektion");
  const [brief, setBrief] = useState(() => `Kollektion från Craft: ${names.join(", ").toLowerCase()}. Samma design för alla klubbar, med klubbens egen logga och färger.`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<{ clubs: number; live: number } | null>(null);

  if (!items.length)
    return (
      <div className={PAGE}>
        <Sidhuvud titel="Klubbarna" />
        <Empty onStart={onStart} />
      </div>
    );

  const product = nwProduct(show ?? items[0].id) ?? (nwProduct(items[0].id) as NwProduct);
  const item = items.find((i) => i.id === product.id) ?? items[0];
  const toggle = (id: string) => setPicked((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const chosen = clubs.filter((c) => picked.has(c.id));

  const send = async () => {
    setBusy(true);
    setError("");
    try {
      const list = items.slice(0, 8);
      await call("/api/v1/newwave/craft/campaigns", {
        title,
        occasion: "Kollektion",
        brief,
        products: list.map((i) => i.id),
        clubIds: chosen.map((c) => c.id),
        designs: Object.fromEntries(list.map((i) => [i.id, { design: i.design, color: i.color }])),
      });
      onSent(list.map((i) => i.id));
      setSent({ clubs: chosen.length, live: chosen.filter((c) => c.live).length });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Något gick fel.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={PAGE}>
      <Sidhuvud oga={`En design · ${clubs.length} klubbar`} titel="Klubbarna" />

      <div className="m-verktyg">
        <div className="m-val" role="group" aria-label="Produkt i förhandsvisningen">
          {items.map((i) => {
            const p = nwProduct(i.id);
            return p ? (
              <button key={i.id} type="button" aria-pressed={i.id === product.id} onClick={() => setShow(i.id)}>
                {p.name.split(",")[0]}
              </button>
            ) : null;
          })}
        </div>
        <button type="button" onClick={() => setPicked(picked.size === clubs.length ? new Set() : new Set(clubs.map((c) => c.id)))} className="m-lank ml-auto px-1">
          {picked.size === clubs.length ? "Avmarkera alla" : "Markera alla"}
        </button>
      </div>

      <ul className="grid grid-cols-2 gap-[14px] min-[700px]:grid-cols-3 min-[1100px]:grid-cols-4">
        {clubs.map((c) => {
          const on = picked.has(c.id);
          return (
            <li key={c.id}>
              <button type="button" onClick={() => toggle(c.id)} aria-pressed={on} className={`m-kort m-kort-lyft group block w-full overflow-hidden p-2 text-left ${on ? "" : "opacity-55 hover:opacity-80"}`}>
                <span className="block overflow-hidden rounded-[var(--m-r-sm)]">
                  <ProductMock product={product} {...(wordmarkLogos(item.design, c.id) ?? { logo: c.logo, logoDark: c.logoDark })} zone={item.design.zone} className="bg-[var(--m-bild)]!" />
                </span>
                <span className="flex items-center justify-between gap-2 px-2 pb-1 pt-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold">{c.name}</span>
                    <span className="m-dam block truncate text-[12.5px]">{c.live ? "I hubben · godkänner i sin dashboard" : `${c.city} · får den via mejl`}</span>
                  </span>
                  <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] ${on ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "shadow-[inset_0_0_0_1.5px_var(--m-line-2)]"}`}>
                    {on ? "✓" : ""}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {sent ? (
        <Done title={`Skickad till ${sent.clubs} ${sent.clubs === 1 ? "klubb" : "klubbar"}`} text={sent.live ? `${sent.live} av dem ser kollektionen direkt under Att godkänna i sin dashboard.` : undefined}>
          <Link href="/newwave/klubb/oversikt" className={SOLID}>
            Se den hos Åsa IF
          </Link>
          <Link href="/newwave/craft/insikter" className={GHOST}>
            Följ kampanjen
          </Link>
        </Done>
      ) : (
        <div className="m-kort grid gap-5 p-6 min-[900px]:grid-cols-[1fr_1.4fr]">
          <div className="m-falt">
            <label htmlFor="nw-kampanj-namn">Namn på kampanjen</label>
            <input id="nw-kampanj-namn" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
          </div>
          <div className="m-falt">
            <label htmlFor="nw-kampanj-text">Till klubbarna</label>
            <textarea id="nw-kampanj-text" value={brief} onChange={(e) => setBrief(e.target.value)} maxLength={1200} rows={3} className="py-3" />
          </div>
          <div className="flex flex-wrap items-center gap-3 min-[900px]:col-span-2">
            <button type="button" onClick={send} disabled={busy || !chosen.length || title.trim().length < 2 || brief.trim().length < 10} className={`${SOLID} ${busy ? "m-vanta" : ""}`}>
              {busy ? "Skickar…" : `Skicka till ${chosen.length} ${chosen.length === 1 ? "klubb" : "klubbar"}`}
            </button>
            <p className="m-dam">
              {Math.min(items.length, 8)} {items.length === 1 ? "produkt" : "produkter"}
            </p>
            {error ? (
              <p role="alert" className="m-fel">
                {error}
              </p>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

// --- Återförsäljaren -----------------------------------------------------------------------------

/** Återförsäljaren gör en offert på kollektionen åt sin kund och fortsätter i offertflödet. */
export function QuoteTab({ slug, markup, kit, items, onStart }: { slug: string; markup: number; kit: BrandKit; items: Item[]; onStart: () => void }) {
  const router = useRouter();
  const steps = useSteps();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [company, setCompany] = useState(kit.source.kind === "standard" || isOwnKit(kit) ? "" : kit.name);
  const [contact, setContact] = useState("");
  const [email, setEmail] = useState("");
  const [needBy, setNeedBy] = useState("");

  const lineOf = (i: Item): QuoteLineInput | null => {
    const p = nwProduct(i.id);
    if (!p) return null;
    const { logo, logoDark } = printLogos(kit, i);
    return { productId: i.id, sizes: splitSizes(p, qty[i.id] ?? 50), design: i.design, color: i.color, logo: logo ?? PLACEHOLDER.light, logoDark };
  };
  const priced = items.flatMap((i) => {
    const l = lineOf(i);
    const line = l && priceLine(l, markup);
    return line ? [{ i, line }] : [];
  });
  const total = priced.reduce((s, x) => s + x.line.total, 0);
  const ready = company.trim().length >= 2 && contact.trim().length >= 2 && /\S+@\S+\.\S+/.test(email) && priced.some((x) => x.line.qty > 0);

  const create = async () => {
    const lines = await steps.run(items, async (i) => ({ ...lineOf(i)!, preview: await itemImage(i, kit) }));
    if (!lines) return;
    try {
      const { id } = await call<{ id: string }>("/api/v1/newwave/quotes", { slug, source: "studio", company: { name: company, contact, email }, needBy: needBy || undefined, lines });
      router.push(`/newwave/shop/offerter/${id}`);
    } catch (e) {
      steps.fail(e instanceof Error ? e.message : "Något gick fel.");
    }
  };

  return (
    <div className={PAGE}>
      <Sidhuvud oga={kit.name} titel="Offert" />
      {items.length ? (
        <>
          <Kort>
            <ul>
              {priced.map(({ i, line }) => (
                <Row key={i.id} item={i} kit={kit}>
                  <label className="flex shrink-0 items-center gap-2 text-[13px] text-[var(--m-muted)]">
                    <span className="sr-only">Antal {line.name}</span>
                    <input type="number" inputMode="numeric" min={1} max={9999} value={qty[i.id] ?? 50} onChange={(e) => setQty((q) => ({ ...q, [i.id]: Math.max(0, Math.min(9999, Number(e.target.value) || 0)) }))} className="m-in min-h-10! w-[76px] px-2.5! text-right tabular-nums" />
                    st
                  </label>
                  <span className="hidden w-[96px] shrink-0 text-right text-[14.5px] font-semibold tabular-nums min-[600px]:block">{sek(line.total)}</span>
                </Row>
              ))}
            </ul>
            <p className="border-t border-[var(--m-line)] px-6 py-4 text-right text-[14.5px]">
              Totalt <b className="tabular-nums">{sek(total)}</b> <span className="text-[var(--m-muted)]">exkl. moms</span>
            </p>
          </Kort>

          <div className="m-kort grid gap-5 p-6 min-[700px]:grid-cols-2">
            <div className="m-falt">
              <label htmlFor="nw-offert-bolag">Kundens företag</label>
              <input id="nw-offert-bolag" value={company} onChange={(e) => setCompany(e.target.value)} maxLength={80} autoComplete="organization" />
            </div>
            <div className="m-falt">
              <label htmlFor="nw-offert-kontakt">Kontaktperson</label>
              <input id="nw-offert-kontakt" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={80} autoComplete="name" />
            </div>
            <div className="m-falt">
              <label htmlFor="nw-offert-epost">E-post</label>
              <input id="nw-offert-epost" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} autoComplete="email" />
            </div>
            <div className="m-falt">
              <label htmlFor="nw-offert-datum">Behövs senast (valfritt)</label>
              <input id="nw-offert-datum" type="date" value={needBy} onChange={(e) => setNeedBy(e.target.value)} />
            </div>
            <div className="flex flex-wrap items-center gap-3 min-[700px]:col-span-2">
              <button type="button" onClick={create} disabled={steps.busy || !ready} className={`${SOLID} ${steps.busy ? "m-vanta" : ""}`}>
                {progress(steps, "Förbereder bild") ?? "Skapa offerten"}
              </button>
              {steps.error ? (
                <p role="alert" className="m-fel">
                  {steps.error}
                </p>
              ) : null}
            </div>
          </div>
        </>
      ) : (
        <Empty onStart={onStart} />
      )}
    </div>
  );
}
