"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { LogoResult } from "@/lib/logo";
import type { Brandbook } from "@/lib/newwave/brandKit";
import { nwProduct } from "@/lib/newwave/catalog";
import { OCCASIONS, type OccasionId, offeredOccasions } from "@/lib/newwave/occasions";
import { luminance } from "@/lib/newwave/theme";
import { BUILDER_STEPS, SHOP_CATALOG, SHOP_PACKS, costPrice, fromPrice, sek, stepsDone, type BuilderStep, type Reseller } from "@/lib/newwave/reseller";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { call, readDataUrl } from "./api";
import { ResellerShare } from "./ShareShop";
import { ShopPreview } from "./ShopPreview";

type Props = { initial: Reseller; initialStep: BuilderStep; ws: string | null };

const EDITABLE = ["name", "website", "logo", "logoDark", "theme", "brandbook", "texts", "products", "occasions", "markup"] as const;
const patchOf = (r: Reseller) => Object.fromEntries(EDITABLE.map((k) => [k, r[k]]).filter(([, v]) => v !== undefined));
const same = (a: Reseller, b: Reseller) => JSON.stringify(patchOf(a)) === JSON.stringify(patchOf(b));

/** Finjustering av en byggd butik. Flikarna går att öppna i vilken ordning som helst. */
export function ShopBuilder({ initial, initialStep, ws }: Props) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState<BuilderStep>(initialStep);
  const [focus, setFocus] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = !same(draft, saved);
  const done = stepsDone(saved);

  const apply = (r: Reseller) => {
    setSaved(r);
    setDraft(r);
    router.refresh();
  };

  const save = async () => {
    if (!dirty) return true;
    setBusy(true);
    setError("");
    try {
      apply((await call<{ reseller: Reseller }>("/api/v1/newwave/reseller", { action: "save", patch: patchOf(draft) })).reseller);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte spara");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const go = async (next: BuilderStep) => {
    if (!(await save())) return;
    setStep(next);
    setFocus(undefined);
  };

  const set = <K extends keyof Reseller>(k: K, v: Reseller[K]) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel={`Redigera ${saved.texts.shopName || saved.name}`}>
        <Link href="/newwave/shop/butiken/ny" className="m-knapp-tyst">
          Bygg om från webbplatsen
        </Link>
      </Sidhuvud>

      <div className="m-verktyg">
        <div role="tablist" aria-label="Redigera butiken" className="m-filter max-w-full flex-nowrap overflow-x-auto">
          {BUILDER_STEPS.map((s) => {
            const on = s.id === step;
            return (
              <button key={s.id} type="button" role="tab" aria-selected={on} onClick={() => go(s.id)} className="shrink-0 whitespace-nowrap">
                <span className={`grid h-4 w-4 place-items-center rounded-full text-[9.5px] font-bold ${done[s.id] ? "bg-[var(--m-accent)] text-[var(--m-on-accent)]" : "shadow-[inset_0_0_0_1px_currentColor] opacity-50"}`} aria-hidden>
                  {done[s.id] ? "✓" : ""}
                </span>
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-[14px] xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="grid min-w-0 content-start gap-[14px]" role="tabpanel">
          {step === "varumarke" ? <BrandStep draft={draft} set={set} /> : null}
          {step === "hemsidan" ? <PageStep draft={draft} set={set} onFocus={setFocus} /> : null}
          {step === "sortiment" ? <RangeStep draft={draft} set={set} onFocus={setFocus} /> : null}
          {step === "publicera" ? <PublishStep saved={saved} dirty={dirty} onSaved={apply} ws={ws} /> : null}

          {error ? (
            <p role="alert" className="m-fel">
              {error}
            </p>
          ) : null}
          {step !== "publicera" ? (
            <div className="m-kort flex flex-wrap items-center gap-3 px-5 py-4">
              <button type="button" disabled={busy || !dirty} onClick={save} className="m-knapp">
                {busy ? "Sparar…" : dirty ? "Spara" : "Allt är sparat"}
              </button>
              {dirty ? (
                <button type="button" onClick={() => setDraft(saved)} className="m-lank">
                  Ångra
                </button>
              ) : null}
              {saved.status === "publicerad" && dirty ? <span className="m-dam">Butiken är live – det ni sparar syns direkt.</span> : null}
            </div>
          ) : null}
        </div>
        <div className="min-w-0 xl:sticky xl:top-6 xl:self-start">
          <ShopPreview shop={draft} focus={step === "hemsidan" || step === "sortiment" ? focus : undefined} />
        </div>
      </div>
    </div>
  );
}

type StepProps = { draft: Reseller; set: <K extends keyof Reseller>(k: K, v: Reseller[K]) => void };

/** Ett avsnitt i redigeringen: ett kort med rubrik (mallen). `text` bara där den behövs, t.ex. vad priserna gäller. */
function Section({ title, text, children }: { title: string; text?: string; children: React.ReactNode }) {
  return (
    <section className="m-kort p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="m-rubrik2">{title}</h2>
        {text ? <p className="m-dam text-[12.5px]">{text}</p> : null}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function BrandStep({ draft, set }: StepProps) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const pdf = useRef<HTMLInputElement>(null);
  const book = draft.brandbook;

  const readBook = async (f: File) => {
    setBusy(true);
    setError("");
    setNote("");
    try {
      if (f.size > 20_000_000) throw new Error("PDF:en är större än 20 MB.");
      const b = await call<Brandbook>("/api/v1/newwave/brandbook", { dataUrl: await readDataUrl(f), name: f.name });
      const colors = b.colors.slice(0, 6).map((c) => ({ name: c.name.slice(0, 40), hex: c.hex.toUpperCase() }));
      set("brandbook", { file: f.name.slice(0, 120), colors, fonts: b.fonts.slice(0, 6).map((s) => s.slice(0, 60)), tone: b.tone.slice(0, 300), rules: b.rules.slice(0, 6).map((s) => s.slice(0, 200)) });
      const primary = colors[0]?.hex;
      if (primary) set("theme", { ...draft.theme, primary, accent: colors.find((c) => c.hex !== primary && luminance(c.hex) < 0.8)?.hex ?? primary });
      setNote(`Läste ${colors.length} färger${b.fonts.length ? `, ${b.fonts.length} typsnitt` : ""} och ${b.rules.length} regler ur profilen. De följer med till butiken och designstudion när du sparar.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte läsa profilen");
    } finally {
      setBusy(false);
    }
  };

  const upload = async (f: File) => {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const logo = await call<LogoResult>("/api/v1/logo", { dataUrl: await readDataUrl(f), name: draft.name });
      set("logo", logo.light);
      set("logoDark", logo.dark);
      if (/^#[0-9A-F]{6}$/i.test(logo.color)) set("theme", { ...draft.theme, primary: logo.color.toUpperCase() });
      setNote("Loggan är uppladdad och märkesfärgen hämtad. Glöm inte att spara.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte läsa loggan");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Section title="Logga">
        <div className="grid grid-cols-2 gap-3">
          <div className="flex h-28 items-center justify-center rounded-[var(--m-r-sm)] bg-[var(--m-bild)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
            {draft.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={draft.logo} alt="Logga på ljus botten" className="max-h-full max-w-full object-contain" />
            ) : (
              <span className="m-dam">Ingen logga än</span>
            )}
          </div>
          <div className="flex h-28 items-center justify-center rounded-[var(--m-r-sm)] bg-[var(--m-stor-bg)] p-4">
            {draft.logoDark || draft.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={draft.logoDark || draft.logo} alt="Logga på mörk botten" className="max-h-full max-w-full object-contain" />
            ) : null}
          </div>
        </div>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} aria-label="Välj loggfil" />
        <button type="button" onClick={() => file.current?.click()} disabled={busy} className="m-knapp-tyst m-liten mt-4">
          {busy ? "Laddar upp…" : draft.logo ? "Byt logga" : "Ladda upp loggan"}
        </button>
        {note ? (
          <p role="status" className="mt-4 rounded-[var(--m-r-sm)] bg-[var(--m-gron-bg)] px-4 py-3 text-[13.5px] text-[var(--m-gron)]">
            {note}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="m-fel mt-4">
            {error}
          </p>
        ) : null}
      </Section>

      <Section title="Grafisk profil">
        {book ? (
          <div className="mb-4 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
            <div className="truncate text-[13.5px] font-semibold">{book.file}</div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {book.colors.map((c, i) => (
                <span key={i} title={`${c.name} ${c.hex}`} className="h-6 w-6 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,0.1)]" style={{ background: c.hex }} />
              ))}
            </div>
            <p className="m-dam mt-2 text-[12.5px]">
              {[book.fonts.join(", "), book.rules.length ? `${book.rules.length} regler för tryck` : ""].filter(Boolean).join(" · ") || "Inga typsnitt eller regler angivna"}
            </p>
          </div>
        ) : null}
        <input ref={pdf} type="file" accept="application/pdf" className="sr-only" onChange={(e) => e.target.files?.[0] && readBook(e.target.files[0])} aria-label="Välj grafisk profil (PDF)" />
        <button type="button" onClick={() => pdf.current?.click()} disabled={busy} className="m-knapp-tyst m-liten">
          {busy ? "Läser…" : book ? "Byt grafisk profil" : "Ladda upp grafisk profil"}
        </button>
      </Section>

      <section className="m-kort grid gap-5 p-6">
        <div className="m-falt">
          <label htmlFor="butik-foretag">Företagsnamn</label>
          <input id="butik-foretag" value={draft.name} onChange={(e) => set("name", e.target.value)} maxLength={60} />
        </div>
        <div className="m-falt">
          <label htmlFor="butik-webbplats">Webbplats</label>
          <input id="butik-webbplats" value={draft.website ?? ""} onChange={(e) => set("website", e.target.value)} placeholder="foretaget.se" />
        </div>
      </section>
    </>
  );
}

type TextField = { key: keyof Reseller["texts"]; label: string; max: number; rows?: number; placeholder?: string; type?: string; wide?: boolean };

/** Hemsidans avsnitt i samma ordning som på sidan; `focus` är avsnittet förhandsvisningen visar. */
const PAGE_SECTIONS: { focus: string; title: string; fields: TextField[] }[] = [
  {
    focus: "hem",
    title: "Startsidan",
    fields: [
      { key: "shopName", label: "Butikens namn", max: 60, wide: true },
      { key: "tagline", label: "Kort rad överst", max: 120, wide: true },
      { key: "heroTitle", label: "Rubrik där kunden lägger in sin logga", max: 90, wide: true },
      { key: "heroText", label: "Text där kunden lägger in sin logga", max: 300, rows: 3, wide: true },
    ],
  },
  {
    focus: "om",
    title: "Om oss",
    fields: [
      { key: "aboutTitle", label: "Rubrik", max: 80, placeholder: "Till exempel Profilkläder från västkusten sedan 2009", wide: true },
      { key: "about", label: "Text", max: 1500, rows: 7, wide: true },
    ],
  },
  {
    focus: "kontakt",
    title: "Kontakt",
    fields: [
      { key: "email", label: "E-post", max: 120, type: "email" },
      { key: "phone", label: "Telefon", max: 40, type: "tel" },
      { key: "address", label: "Adress", max: 160, placeholder: "Gata 1, 123 45 Ort", wide: true },
      { key: "hours", label: "Öppettider", max: 120, placeholder: "Vardagar 8–17", wide: true },
    ],
  },
];

const COLORS: { key: keyof Reseller["theme"]; label: string }[] = [
  { key: "primary", label: "Huvudfärg" },
  { key: "accent", label: "Knappar" },
  { key: "background", label: "Bakgrund" },
];

function PageStep({ draft, set, onFocus }: StepProps & { onFocus: (section: string) => void }) {
  return (
    <>
      {PAGE_SECTIONS.map((s) => (
        <div key={s.focus} onFocus={() => onFocus(s.focus)}>
          <Section title={s.title}>
            {s.focus === "om" && draft.brandbook?.tone ? <p className="m-dam mb-4 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] px-3.5 py-2.5 text-[12.5px]">Tonen i er grafiska profil: {draft.brandbook.tone}</p> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              {s.fields.map((f) => {
                const value = draft.texts[f.key] ?? "";
                const change = (v: string) => set("texts", { ...draft.texts, [f.key]: v });
                const id = `butik-${f.key}`;
                return (
                  <div key={f.key} className={`m-falt min-w-0 ${f.wide ? "sm:col-span-2" : ""}`}>
                    <span className="m-falt-namn flex items-baseline justify-between gap-2">
                      <label htmlFor={id}>{f.label}</label>
                      {f.rows ? (
                        <span className="tracking-normal">
                          {value.length}/{f.max}
                        </span>
                      ) : null}
                    </span>
                    {f.rows ? (
                      <textarea id={id} value={value} rows={f.rows} maxLength={f.max} placeholder={f.placeholder} onChange={(e) => change(e.target.value)} className="resize-y py-3" />
                    ) : (
                      <input id={id} type={f.type ?? "text"} value={value} maxLength={f.max} placeholder={f.placeholder} onChange={(e) => change(e.target.value)} />
                    )}
                  </div>
                );
              })}
            </div>
          </Section>
        </div>
      ))}
      <div onFocus={() => onFocus("hem")}>
        <ColorSection draft={draft} set={set} />
      </div>
    </>
  );
}

function ColorSection({ draft, set }: StepProps) {
  return (
    <Section title="Färger">
      <div className="grid grid-cols-3 gap-3">
        {COLORS.map((c) => (
          <label key={c.key} className="block min-w-0 rounded-[var(--m-r-sm)] p-3 shadow-[inset_0_0_0_1px_var(--m-line)]">
            <span className="relative block h-14 overflow-hidden rounded-[10px] shadow-[inset_0_0_0_1px_var(--m-line)]" style={{ background: draft.theme[c.key] }}>
              <input type="color" value={draft.theme[c.key]} onChange={(e) => set("theme", { ...draft.theme, [c.key]: e.target.value.toUpperCase() })} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={c.label} />
            </span>
            <span className="mt-2 block truncate text-[13px] font-semibold">{c.label}</span>
            <input
              value={draft.theme[c.key]}
              onChange={(e) => /^#[0-9A-Fa-f]{0,6}$/.test(e.target.value) && set("theme", { ...draft.theme, [c.key]: e.target.value.toUpperCase() })}
              className="mt-0.5 w-full bg-transparent font-mono text-[12px] text-[var(--m-muted)] outline-none"
              aria-label={`${c.label}, hex`}
            />
          </label>
        ))}
      </div>
    </Section>
  );
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Paketen, påslaget och prislistan: vad kunden betalar, vad New Wave tar och vad som blir kvar. */
export function RangePicker({ products, markup, onChange, catalog = SHOP_CATALOG.map((p) => p.id) }: { products: string[]; markup: number; onChange: (v: { products?: string[]; markup?: number }) => void; catalog?: string[] }) {
  const all = catalog.map(nwProduct).filter((p) => p !== undefined);
  const categories = [...new Set(all.map((p) => p.category))];
  const chosen = new Set(products);
  const toggle = (ids: string[], on: boolean) => onChange({ products: on ? [...new Set([...products, ...ids])] : products.filter((id) => !ids.includes(id)) });
  const rows = all.filter((p) => chosen.has(p.id));
  const packs = SHOP_PACKS.map((p) => ({ ...p, products: p.products.filter((id) => catalog.includes(id)) })).filter((p) => p.products.length);

  return (
    <>
      <Section title="Börja från ett paket">
        <ul className="grid gap-2 sm:grid-cols-2">
          {packs.map((pk) => {
            const on = sameSet(pk.products, products) && pk.markup === markup;
            return (
              <li key={pk.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange({ products: pk.products, markup: pk.markup })}
                  className={`flex w-full items-center gap-3 rounded-[var(--m-r-sm)] p-3 text-left transition-shadow ${on ? "shadow-[inset_0_0_0_2px_var(--m-accent)]" : "shadow-[inset_0_0_0_1px_var(--m-line)] hover:shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`}
                >
                  <span className="flex shrink-0 -space-x-4">
                    {pk.products.slice(0, 2).map((id) => {
                      const p = nwProduct(id);
                      return p ? (
                        <span key={id} className="m-bild h-11 w-11 p-0.5 shadow-[0_0_0_2px_var(--m-surface),inset_0_0_0_1px_var(--m-line)]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.photo} alt="" loading="lazy" />
                        </span>
                      ) : null;
                    })}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold leading-tight">{pk.name}</span>
                    <span className="m-dam mt-0.5 block text-[12.5px] leading-snug">{pk.text}</span>
                    <span className="mt-0.5 block text-[12px] font-semibold">
                      {pk.products.length} produkter · +{pk.markup} %
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="Ert påslag">
        <div className="flex items-center gap-4">
          <input type="range" min={-10} max={40} step={1} value={markup} onChange={(e) => onChange({ markup: Number(e.target.value) })} className="min-w-0 flex-1 accent-[var(--m-accent)]" aria-label="Påslag i procent" />
          <span className="m-tal w-20 shrink-0 text-right text-[26px]">
            {markup > 0 ? "+" : ""}
            {markup} %
          </span>
        </div>
      </Section>

      <section className="m-kort m-lista">
        <div className="m-list-huvud flex-wrap">
          <h2 className="m-rubrik2">Prislista ({rows.length} produkter)</h2>
          <p className="m-dam text-[12.5px]">Per styck vid 100 st med standardtryck, exkl. moms.</p>
        </div>
        {rows.length ? (
          <table className="m-tabell [&_td]:h-12">
            <thead>
              <tr>
                <th>Produkt</th>
                <th className="text-right">Kunden betalar</th>
                <th className="hidden text-right sm:table-cell">New Wave</th>
                <th className="text-right">Ni tjänar</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const price = fromPrice(p, markup);
                const cost = costPrice(p);
                return (
                  <tr key={p.id}>
                    <td className="max-w-0 truncate">{p.name}</td>
                    <td className="m-num text-right font-semibold">{sek(price)}</td>
                    <td className="m-num hidden text-right text-[var(--m-muted)] sm:table-cell">{sek(cost)}</td>
                    <td className={`m-num text-right font-semibold ${price - cost > 0 ? "text-[var(--m-gron)]" : "text-[var(--m-danger)]"}`}>{sek(price - cost)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="m-tomt">Välj ett paket eller produkter nedan.</p>
        )}
      </section>

      <details className="group m-kort">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-5 [&::-webkit-details-marker]:hidden">
          <span className="m-rubrik2">
            Välj produkter själv <span className="m-dam font-normal">({products.length} av {all.length})</span>
          </span>
          <span aria-hidden className="m-rund transition-transform group-open:rotate-180">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
        </summary>
        <div className="flex flex-col gap-6 border-t border-[var(--m-line)] px-6 py-5">
          {categories.map((c) => {
            const items = all.filter((p) => p.category === c);
            const every = items.every((p) => chosen.has(p.id));
            return (
              <div key={c}>
                <div className="mb-2.5 flex items-center justify-between">
                  <p className="m-oga-utan">{c}</p>
                  <button type="button" onClick={() => toggle(items.map((p) => p.id), !every)} className="m-lank text-[12.5px]">
                    {every ? "Ta bort alla" : "Välj alla"}
                  </button>
                </div>
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {items.map((p) => {
                    const on = chosen.has(p.id);
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggle([p.id], !on)}
                          className={`relative block w-full overflow-hidden rounded-[var(--m-r-sm)] text-left transition-shadow ${on ? "shadow-[inset_0_0_0_2px_var(--m-accent)]" : "shadow-[inset_0_0_0_1px_var(--m-line)] hover:shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`}
                        >
                          <span className="m-bild aspect-square w-full grid-rows-1 p-1.5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={p.photo} alt="" loading="lazy" />
                          </span>
                          <span className={`absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold ${on ? "bg-[var(--m-accent)] text-[var(--m-on-accent)]" : "bg-[var(--m-surface)] shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`}>{on ? "✓" : ""}</span>
                          <span className="block truncate px-2 pb-2 pt-1 text-[12px] font-semibold">{p.name}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </details>
    </>
  );
}

function RangeStep({ draft, set, onFocus }: StepProps & { onFocus: (section: string | undefined) => void }) {
  return (
    <>
      <div className="grid gap-[14px]" onFocusCapture={() => onFocus(undefined)} onPointerDownCapture={() => onFocus(undefined)}>
        <RangePicker
          products={draft.products}
          markup={draft.markup}
          onChange={(v) => {
            if (v.products) set("products", v.products);
            if (v.markup !== undefined) set("markup", v.markup);
          }}
        />
      </div>
      <div onFocusCapture={() => onFocus("event")} onPointerDownCapture={() => onFocus("event")}>
        <OccasionSection draft={draft} set={set} />
      </div>
    </>
  );
}

/** Tillfällena kunderna kan planera i butiken. Varje tillfälle tar med sina produkter, även de som inte ligger i sortimentet. */
function OccasionSection({ draft, set }: StepProps) {
  const on = new Set(offeredOccasions(draft).map((o) => o.id));
  const toggle = (id: OccasionId) => set("occasions", OCCASIONS.filter((o) => (o.id === id ? !on.has(id) : on.has(o.id))).map((o) => o.id));
  return (
    <Section title="Event i butiken">
      <ul className="grid gap-2 sm:grid-cols-2">
        {OCCASIONS.map((o) => {
          const active = on.has(o.id);
          const outside = o.products.filter((id) => !draft.products.includes(id)).length;
          return (
            <li key={o.id}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => toggle(o.id)}
                className={`flex w-full items-center gap-3 rounded-[var(--m-r-sm)] p-2 text-left transition-[box-shadow,opacity] ${active ? "shadow-[inset_0_0_0_2px_var(--m-accent)]" : "opacity-60 shadow-[inset_0_0_0_1px_var(--m-line)] hover:opacity-100"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={o.scene} alt="" className="h-12 w-[72px] shrink-0 rounded-[10px] object-cover" loading="lazy" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold">{o.name}</span>
                  <span className="m-dam block truncate text-[12px]" title={outside ? `${outside} av produkterna ligger inte i sortimentet men kan beställas för tillfället` : undefined}>
                    {o.products.length} produkter{outside ? ` · ${outside} nya` : ""}
                  </span>
                </span>
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${active ? "bg-[var(--m-accent)] text-[var(--m-on-accent)]" : "shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`} aria-hidden>
                  {active ? "✓" : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {on.size ? null : <p className="m-dam mt-3 text-[12.5px]">Inga tillfällen valda. Event-delen syns inte i butiken.</p>}
    </Section>
  );
}

function PublishStep({ saved, dirty, onSaved, ws }: { saved: Reseller; dirty: boolean; onSaved: (r: Reseller) => void; ws: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const live = saved.status === "publicerad";
  const checks = [
    { ok: Boolean(saved.logo), label: "Logga" },
    { ok: Boolean(saved.texts.heroTitle), label: "Rubrik på startsidan" },
    { ok: Boolean(saved.texts.email || saved.texts.phone), label: "Kontaktuppgifter", optional: true },
    { ok: saved.products.length > 0, label: `Produkter (${saved.products.length})` },
  ];
  const ready = checks.every((c) => c.ok || c.optional);

  const toggle = async () => {
    setBusy(true);
    setError("");
    try {
      onSaved((await call<{ reseller: Reseller }>("/api/v1/newwave/reseller", { action: live ? "unpublish" : "publish" })).reseller);
      setConfirm(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte publicera");
    } finally {
      setBusy(false);
    }
  };

  if (live)
    return (
      <>
        <h2 className="m-rubrik2 flex items-center gap-2.5">
          <span className="m-prick" aria-hidden />
          Butiken är live
        </h2>
        <ResellerShare shop={saved} ws={ws} />
        <div className="m-kort flex flex-wrap items-center gap-3 px-5 py-4 text-[13.5px]">
          {confirm ? (
            <>
              <span>Kunderna kommer inte åt butiken förrän ni publicerar igen.</span>
              <button type="button" onClick={toggle} disabled={busy} className="m-knapp-tyst m-liten m-fara">
                {busy ? "Avpublicerar…" : "Ja, avpublicera"}
              </button>
              <button type="button" onClick={() => setConfirm(false)} className="m-lank">
                Avbryt
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className="m-lank text-[var(--m-muted)]">
              Avpublicera butiken
            </button>
          )}
        </div>
        {error ? (
          <p role="alert" className="m-fel">
            {error}
          </p>
        ) : null}
      </>
    );

  return (
    <>
      <Section title="Klart att publicera?">
        <ul className="-mx-6 -mb-6">
          {checks.map((c) => (
            <li key={c.label} className="m-rad min-h-[56px] grid-cols-[20px_minmax(0,1fr)_auto] text-[14.5px]">
              <span className={`grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold ${c.ok ? "bg-[var(--m-accent)] text-[var(--m-on-accent)]" : "shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`}>{c.ok ? "✓" : ""}</span>
              <span className={c.ok ? "" : "text-[var(--m-muted)]"}>{c.label}</span>
              {!c.ok ? <span className={`m-marke ${c.optional ? "m-gra" : "m-orange"}`}>{c.optional ? "Valfritt" : "Saknas"}</span> : <span />}
            </li>
          ))}
        </ul>
      </Section>
      {dirty ? <p className="m-dam">Ni har osparade ändringar – spara dem först.</p> : null}
      <div>
        <button type="button" onClick={toggle} disabled={busy || !ready || dirty} className="m-knapp">
          {busy ? "Publicerar…" : "Publicera butiken"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="m-fel">
          {error}
        </p>
      ) : null}
    </>
  );
}
