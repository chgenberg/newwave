"use client";

import { useEffect, useMemo, useState } from "react";
import { wordmarkUrl } from "@/lib/newwave/wordmark/spec";

type Club = { id: string; name: string; municipality: string; sport: string; colors: string[]; logo: string };
type Template = { id: string; name: string };
type Kind = "plagg" | "halsduk";
type Sku = { sku: string; name: string; kind: Kind };
/** Bildgranskarens besked om tryckytan på New Waves plagg; en produkt som är stoppad eller ogranskad skapas inte. */
type Review = { besked: string; yta: string; skal?: string };
type Stopped = { clubId: string; sku: string; name: string; besked: string; yta: string; farg: string; skal?: string };
type Design = { kind: "mall"; template: string; name: string } | { kind: "fil"; designId: string; art: string; name: string };
type PreviewItem = { clubId: string; sku: string; title: string; mockupUrl: string; priceSek: number; review?: Review };
type Published = { designId: string; clubs: { clubId: string; products: { id: string; title: string; sku: string; priceSek: number; mockupUrl: string }[] }[]; stoppade: Stopped[] };
type Job = { producer: "tryckeri" | "stickeri"; status: string; tracking: string | null; files: { name: string; label: string; url: string }[] };
/** `unitSek` 0: priset sätts av New Wave (deras blankplagg har inget pris här). */
type Status = { status: string; erpRef: string | null; lines: { title: string; size: string | null; qty: number; unitSek: number; kind: Kind }[]; totalSek: number; jobs: Job[] };
type Order = Status & { orderId: string; number: string; statusPath: string };

const STATUS: Record<string, string> = { ny: "Ny", accepterad: "Accepterad", "i produktion": "I produktion", skickad: "Skickad", fel: "Problem", mottagen: "Mottagen", bekräftad: "Bekräftad", "delvis skickad": "Delvis skickad", avbruten: "Avbruten" };
const NEXT: Record<string, string | null> = { ny: "Acceptera", accepterad: "Starta produktionen", "i produktion": "Markera som skickad", skickad: null, fel: null };
const PRODUCER = { tryckeri: { name: "Tryckeriet", kind: "plagg", text: "Plaggen: tryckfiler, korrektur och arbetsorder." }, stickeri: { name: "Stickeriet", kind: "halsduk", text: "Halsduken: stickfilen i stickeriets format, med stickorder." } } as const;
const NO_PRICE = "Pris sätts av New Wave";
const stopped = (r?: Review) => r?.besked === "stoppad" || r?.besked === "ogranskad";
/** "t-shirt, hoodie och crewneck". */
const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} och ${names.at(-1)}` : (names[0] ?? ""));

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/v1/poc/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Steget gick inte att göra.");
  return json as T;
}

/** Designen för en klubb, som den trycks: wordmarket med klubbens namn, eller filen i klubbens färger med märket. */
const artFor = (d: Design, clubId: string, size = 800) => (d.kind === "mall" ? wordmarkUrl({ template: d.template, icon: true, ornament: true }, clubId, "light", size) : `/api/v1/craft/designs/${d.designId}/art?c=${encodeURIComponent(clubId)}`);

/**
 * Den guidade demon: tre klubbar, tre designer (eller en egen), och hela vägen till kunden. `skus` är New Waves
 * blankplagg – och halsduken när stickat är med i flödet (lib/poc/urval.ts); utan den visas varken halsduk eller stickeri.
 */
export function DemoFlow({ loggedIn, clubs, templates, skus }: { loggedIn: boolean; clubs: Club[]; templates: Template[]; skus: Sku[] }) {
  const [authed, setAuthed] = useState(loggedIn);
  const [password, setPassword] = useState("");
  const [picked, setPicked] = useState<string[]>(clubs.map((c) => c.id));
  const [design, setDesign] = useState<Design | null>(null);
  const [preview, setPreview] = useState<{ key: string; items: PreviewItem[] } | null>(null);
  const [published, setPublished] = useState<Published | null>(null);
  const [buyer, setBuyer] = useState<string>(clubs[0]?.id ?? "");
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  // Redan inloggad som Craft: demon behöver också tryckeriets och stickeriets roller för att visa deras filer.
  useEffect(() => {
    if (loggedIn) void call({ action: "start" }).catch(() => {});
  }, [loggedIn]);

  const chosen = clubs.filter((c) => picked.includes(c.id));
  const designKey = design ? (design.kind === "mall" ? `t:${design.template}` : `d:${design.designId}`) : "";
  const previewKey = `${designKey}|${picked.join(",")}`;
  const byId = useMemo(() => new Map(clubs.map((c) => [c.id, c])), [clubs]);

  // Förhandsvisningen: samma titlar, plaggfärger och bilder som publiceringen ger, för de valda klubbarna.
  useEffect(() => {
    if (!design || !picked.length) return;
    let live = true;
    const key = `${design.kind === "mall" ? `t:${design.template}` : `d:${design.designId}`}|${picked.join(",")}`;
    void fetch("/api/v1/craft/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...(design.kind === "mall" ? { template: design.template } : { designId: design.designId }), clubIds: picked, skus: skus.map((s) => s.sku) }),
    })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((j: { items: PreviewItem[] }) => live && setPreview({ key, items: j.items }));
    return () => {
      live = false;
    };
  }, [design, picked, skus]);

  /** En ändring av klubbarna eller designen börjar om från publiceringen. */
  const reset = () => {
    setPublished(null);
    setOrder(null);
    setError("");
  };

  async function run<T>(what: string, fn: () => Promise<T>) {
    setBusy(what);
    setError("");
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Steget gick inte att göra.");
      return null;
    } finally {
      setBusy("");
    }
  }

  // Rätten att använda filen bekräftas innan den laddas upp; servern kräver den.
  const [vantar, setVantar] = useState<File | null>(null);
  async function upload(file: File) {
    setVantar(null);
    await run("upload", async () => {
      const form = new FormData();
      form.set("name", `Egen design ${new Date().toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`);
      form.set("file", file);
      form.set("ratt", new Date().toISOString());
      const res = await fetch("/api/v1/craft/designs", { method: "POST", body: form });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Bilden gick inte att ladda upp.");
      reset();
      setDesign({ kind: "fil", designId: json.design.id, art: json.design.art, name: "Egen design" });
    });
  }

  // New Waves sortiment är inte hämtat: demon har inga plagg, och säger det i stället för att visa tomma steg.
  if (!skus.length)
    return (
      <p className="m-kort m-0 px-5 py-4 text-[14px]">
        New Waves sortiment är inte hämtat, så demon har inga plagg att visa.{" "}
        <a href="/newwave/craft/integration" className="m-lank underline underline-offset-4">
          Hämta sortimentet
        </a>
      </p>
    );

  if (!authed)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run("start", async () => {
            await call({ action: "start", password });
            setAuthed(true);
          });
        }}
        className="m-kort grid max-w-[520px] gap-3.5 p-5 sm:p-6"
      >
        <div className="m-falt">
          <label htmlFor="demo-losenord">Crafts lösenord</label>
          <input id="demo-losenord" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && (
          <p role="alert" className="m-fel">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy === "start"} className="m-knapp m-bred">
          {busy === "start" ? "Startar …" : "Starta demon"}
        </button>
      </form>
    );

  const items = preview?.key === previewKey ? preview.items : null;
  const jobs = order?.jobs ?? [];
  const allShipped = jobs.length > 0 && jobs.every((j) => j.status === "skickad");
  // Halsduken och stickeriet syns bara när halsduken är med i demon; i ordern bara producenterna som har något att göra.
  const [scarf, garments] = [skus.some((s) => s.kind === "halsduk"), skus.some((s) => s.kind === "plagg")];
  const producers = (["tryckeri", "stickeri"] as const).filter((p) => (order ? order.lines : skus).some((x) => x.kind === PRODUCER[p].kind));
  const unpriced = order?.lines.some((l) => !(l.unitSek > 0)) ?? false;
  /** Klubbarna som fick produkter i shoppen: bara där går provordern att lägga. */
  const shops = published?.clubs.filter((p) => p.products.length) ?? [];
  /** Det valda i en grupp av kort: en ring i bläck; det övriga en tunn ring. */
  const vald = (on: boolean) => (on ? "shadow-[inset_0_0_0_2px_var(--m-ink)]" : "shadow-[inset_0_0_0_1px_var(--m-line)] hover:shadow-[inset_0_0_0_1px_var(--m-line-2)]");

  return (
    <div className="grid gap-3.5">
      {error && (
        <p role="alert" className="m-fel sticky top-3 z-10 rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-4 py-3 shadow-[0_14px_30px_-18px_var(--m-djup)]">
          {error}
        </p>
      )}

      <Step n={1} title="Välj klubbar" text="Tre föreningar i Linköping.">
        <div className="grid gap-2.5 sm:grid-cols-3">
          {clubs.map((c) => {
            const on = picked.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const next = on ? picked.filter((x) => x !== c.id) : clubs.map((x) => x.id).filter((x) => x === c.id || picked.includes(x));
                  if (!next.length) return;
                  reset();
                  setPicked(next);
                  if (!next.includes(buyer)) setBuyer(next[0]);
                }}
                className={`flex items-center gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-surface)] p-3 text-left transition-[box-shadow,opacity] ${vald(on)} ${on ? "" : "opacity-60 hover:opacity-100"}`}
              >
                <span className="m-bild h-14 w-14 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={c.logo} alt="" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{c.name}</span>
                  <span className="m-dam block truncate">{[c.municipality, c.sport].filter(Boolean).join(" · ")}</span>
                  <span className="mt-1 flex gap-1">
                    {c.colors.slice(0, 3).map((hex) => (
                      <span key={hex} className="h-3 w-3 rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: hex }} />
                    ))}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </Step>

      <Step n={2} title="Välj en design – eller ladda upp en egen" text={`Visas här med ${chosen[0]?.name ?? "den första klubben"}.`}>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {templates.map((t) => {
            const on = design?.kind === "mall" && design.template === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  reset();
                  setDesign({ kind: "mall", template: t.id, name: t.name });
                }}
                className={`overflow-hidden rounded-[var(--m-r-sm)] bg-[var(--m-surface)] text-left transition-shadow ${vald(on)}`}
              >
                <span className="relative block aspect-[4/3] bg-[var(--m-tint)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={wordmarkUrl({ template: t.id, icon: true, ornament: true }, chosen[0]?.id ?? clubs[0].id, "light", 480)} alt="" className="absolute inset-0 h-full w-full object-contain p-[10%]" />
                </span>
                <span className="block px-3 py-2.5 text-[13.5px] font-semibold">{t.name}</span>
              </button>
            );
          })}
          <label className={`flex cursor-pointer flex-col overflow-hidden rounded-[var(--m-r-sm)] bg-[var(--m-surface)] transition-shadow has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--m-ink)] ${vald(design?.kind === "fil")}`}>
            <span className="relative grid aspect-[4/3] place-items-center bg-[var(--m-tint)]">
              {design?.kind === "fil" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={design.art} alt="" className="absolute inset-0 h-full w-full object-contain p-[10%]" />
              ) : (
                <span className="m-dam text-center">{busy === "upload" ? "Laddar upp …" : "+ PNG, JPG eller SVG"}</span>
              )}
            </span>
            <span className="block px-3 py-2.5 text-[13.5px] font-semibold">Egen design</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setVantar(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        {vantar ? (
          <label className="mt-4 flex w-fit cursor-pointer items-start gap-3 text-[13.5px] leading-snug">
            <input type="checkbox" checked={false} onChange={() => void upload(vantar)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--m-ink)]" data-ratt />
            <span>Vi har rätt att använda {vantar.name}.</span>
          </label>
        ) : null}
      </Step>

      <Step n={3} title="Samma design – för varje klubb" text={`Ritad på ${scarf && garments ? "plaggen och halsduken" : scarf ? "halsduken, i klubbens garner" : "plaggen"}.`} disabled={!design}>
        {design && (
          <div className="grid gap-3.5 lg:grid-cols-3">
            {chosen.map((c) => (
              <div key={c.id} className="rounded-[var(--m-r-sm)] bg-[var(--m-bg)] p-3">
                <div className="flex items-center gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={c.logo} alt="" className="h-7 w-7 object-contain" />
                  <span className="truncate text-[14px] font-semibold">{c.name}</span>
                </div>
                <div className="m-bild mt-2 aspect-[4/3]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={artFor(design, c.id)} alt={`${design.name} för ${c.name}`} className="p-[8%]" />
                </div>
                <div className={`mt-2 grid gap-2 ${skus.length % 2 ? "grid-cols-3" : "grid-cols-2"}`}>
                  {skus.map((s) => {
                    const item = items?.find((i) => i.clubId === c.id && i.sku === s.sku);
                    return (
                      <div key={s.sku} className="overflow-hidden rounded-[var(--m-r-sm)] bg-[var(--m-bild)]">
                        <div className="relative aspect-square">
                          {item ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={item.mockupUrl} alt={item.title} loading="lazy" className="absolute inset-0 h-full w-full object-contain" />
                          ) : (
                            <div className="m-vanta absolute inset-0 bg-[var(--m-tint)]" />
                          )}
                        </div>
                        <span className="block truncate px-2 pb-1.5 text-[11.5px] text-[var(--m-muted)]">
                          {s.name}
                          {item && item.priceSek > 0 ? ` · ${item.priceSek} kr` : ""}
                          {stopped(item?.review) ? <span className="block font-semibold text-[var(--m-danger)]">Stoppad</span> : null}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Step>

      <Step n={4} title="Publicera i klubbarnas shoppar" text="Bildgranskaren ser varje tryckyta först." disabled={!design}>
        {published ? (
          <>
            <ul className="m-kort m-lista">
              {published.clubs.map((p, i) => (
                <li key={p.clubId} className={`m-rad grid-cols-[minmax(0,1fr)_auto] py-3 ${i ? "" : "border-t-0"}`}>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{byId.get(p.clubId)?.name}</span>
                    <span className="m-dam block">
                      {p.products.length} {p.products.length === 1 ? "produkt" : "produkter"} i shoppen
                    </span>
                  </span>
                  <a href={`/intersport/${p.clubId}`} target="_blank" rel="noreferrer" className="m-knapp-tyst m-liten">
                    Öppna shoppen ↗
                  </a>
                </li>
              ))}
            </ul>
            {published.stoppade.length ? (
              <div role="alert" className="mt-3 rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-4 py-3">
                <p className="m-fel">
                  Bildgranskaren stoppade {published.stoppade.length} {published.stoppade.length === 1 ? "produkt" : "produkter"} – {published.stoppade.length === 1 ? "den" : "de"} skapades inte.
                </p>
                <ul className="mt-1.5 grid gap-0.5 text-[13px] text-[var(--m-danger)]">
                  {published.stoppade.map((x) => (
                    <li key={`${x.clubId}-${x.sku}`}>
                      {byId.get(x.clubId)?.name} · {x.name}, {x.farg.toLowerCase()}: {x.skal ?? (x.besked === "ogranskad" ? "bildgranskaren gick inte att nå" : `ytan ${x.yta.toLowerCase()} är stoppad`)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : (
          <Primary
            busy={busy === "publicera"}
            onClick={() =>
              design &&
              void run("publicera", async () => {
                const r = await call<Published>({ action: "publicera", ...(design.kind === "mall" ? { template: design.template } : { designId: design.designId }), clubIds: picked });
                setPublished(r);
              })
            }
          >
            Publicera i {picked.length === 1 ? "klubbens shop" : `de ${picked.length} klubbarnas shoppar`}
          </Primary>
        )}
      </Step>

      <Step n={5} title="En kund handlar" text={`Provordern: ${listed(skus.map((s) => s.name.toLowerCase()))}, hämtas i butik.`} disabled={!published}>
        {order ? (
          <div className="rounded-[var(--m-r-sm)] bg-[var(--m-bg)] p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-[family-name:var(--m-mono)] text-[15px] font-semibold">{order.number}</span>
              <Pill status={order.status} />
              {order.erpRef && <span className="m-dam">Affärssystemets nummer {order.erpRef}</span>}
            </div>
            <ul className="mt-2 text-[13.5px]">
              {order.lines.map((l) => (
                <li key={l.title}>
                  {l.qty} × {l.title}
                  {l.size ? `, ${l.size}` : ""}
                  {l.unitSek > 0 ? ` – ${l.unitSek} kr` : ""}
                </li>
              ))}
            </ul>
            <p className="m-0 mt-1 text-[13.5px] font-semibold">{order.totalSek > 0 ? `Totalt ${order.totalSek} kr${unpriced ? " · plaggens pris sätts av New Wave" : ""}` : NO_PRICE}</p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {shops.length > 1 && (
              <select value={shops.some((p) => p.clubId === buyer) ? buyer : shops[0].clubId} onChange={(e) => setBuyer(e.target.value)} aria-label="Klubbens shop" className="m-in w-auto rounded-full">
                {shops.map((p) => (
                  <option key={p.clubId} value={p.clubId}>
                    {byId.get(p.clubId)?.name}
                  </option>
                ))}
              </select>
            )}
            <Primary
              busy={busy === "order"}
              onClick={() =>
                published &&
                shops.length > 0 &&
                void run("order", async () => {
                  const club = shops.some((p) => p.clubId === buyer) ? buyer : shops[0].clubId;
                  setOrder(await call<Order>({ action: "order", clubId: club, designId: published.designId }));
                })
              }
            >
              Lägg provordern
            </Primary>
          </div>
        )}
      </Step>

      <Step
        n={6}
        title={producers.length > 1 ? "Tryckeriet och stickeriet" : PRODUCER[producers[0] ?? "tryckeri"].name}
        text={producers.length > 1 ? "Plaggen till tryckeriet, halsduken till stickeriet." : `Ordern går till ${PRODUCER[producers[0] ?? "tryckeri"].name.toLowerCase()} med filerna.`}
        disabled={!order}
      >
        <div className={`grid gap-3.5 ${producers.length > 1 ? "md:grid-cols-2" : "max-w-[560px]"}`}>
          {producers.map((p) => {
            const job = jobs.find((j) => j.producer === p);
            const proof = job?.files.find((f) => /korrektur/i.test(f.name) && /\.png$/i.test(f.name));
            const next = job ? NEXT[job.status] : null;
            return (
              <div key={p} className="rounded-[var(--m-r-sm)] bg-[var(--m-bg)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="m-rubrik2 text-[15px]">{PRODUCER[p].name}</span>
                  {job && <Pill status={job.status} />}
                </div>
                <span className="m-dam mt-0.5 block">{PRODUCER[p].text}</span>
                {job ? (
                  <>
                    {proof && (
                      <a href={proof.url} target="_blank" rel="noreferrer" className="m-bild mt-3 aspect-[16/10]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={proof.url} alt={proof.label} />
                      </a>
                    )}
                    <ul className="mt-3 flex flex-wrap gap-1.5">
                      {job.files.slice(0, 6).map((f) => (
                        <li key={f.name}>
                          <a href={f.url} target="_blank" rel="noreferrer" className="m-knapp-tyst m-liten inline-flex max-w-[240px] min-h-8 bg-[var(--m-surface)] px-3 text-[12px]">
                            <span className="truncate">↓ {f.label}</span>
                          </a>
                        </li>
                      ))}
                      {job.files.length > 6 && <li className="m-dam px-1 py-1.5 text-[12px]">+ {job.files.length - 6} filer till</li>}
                    </ul>
                    <div className="mt-3 flex items-center gap-3">
                      {next ? (
                        <Primary
                          busy={busy === p}
                          onClick={() =>
                            order &&
                            void run(p, async () => {
                              const s = await call<Status>({ action: "producent", orderId: order.orderId, producer: p });
                              setOrder({ ...order, ...s });
                            })
                          }
                        >
                          {next}
                        </Primary>
                      ) : (
                        <span className="text-[13.5px] font-semibold text-[var(--m-gron)]">Skickad{job.tracking ? ` · spårning ${job.tracking}` : ""}</span>
                      )}
                    </div>
                  </>
                ) : (
                  <span className="m-dam mt-3 block">{order ? "Väntar på affärssystemet …" : "Inget jobb än."}</span>
                )}
              </div>
            );
          })}
        </div>
      </Step>

      <Step n={7} title="Kunden ser sin order" text="Bekräftad, i produktion och skickad med spårningsnummer." disabled={!order}>
        {order && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[14.5px]">
              {allShipped ? "Ordern är skickad – kunden ser spårningsnumren." : `Ordern är ${(STATUS[order.status] ?? order.status).toLowerCase()}.`}
            </span>
            <a href={order.statusPath} target="_blank" rel="noreferrer" className="m-knapp m-liten">
              Kundens statussida ↗
            </a>
          </div>
        )}
      </Step>

      {(published || order) && (
        <button
          type="button"
          onClick={() => {
            reset();
            setDesign(null);
            setPicked(clubs.map((c) => c.id));
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          className="m-knapp-tyst m-liten justify-self-start"
        >
          Börja om
        </button>
      )}
    </div>
  );
}

function Step({ n, title, text, disabled, children }: { n: number; title: string; text: string; disabled?: boolean; children: React.ReactNode }) {
  return (
    <section className={`m-kort p-5 transition-opacity sm:p-6 ${disabled ? "opacity-40" : ""}`}>
      <div className="flex gap-4">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[13px] font-bold ${disabled ? "bg-[var(--m-tint)] text-[var(--m-muted)]" : "bg-[var(--m-ink)] text-[var(--m-on-ink)]"}`}>{n}</span>
        <div className="min-w-0 flex-1">
          <h2 className="m-rubrik2 pt-1">{title}</h2>
          <p className="m-dam m-0 mt-1 max-w-[720px]">{text}</p>
          {!disabled && <div className="mt-4">{children}</div>}
        </div>
      </div>
    </section>
  );
}

function Primary({ busy, onClick, children }: { busy?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={busy} className="m-knapp">
      {busy ? "Arbetar …" : children}
    </button>
  );
}

function Pill({ status }: { status: string }) {
  const done = status === "skickad";
  return <span className={`m-marke ${done ? "m-gron" : "bg-[var(--m-surface)] shadow-[inset_0_0_0_1px_var(--m-line)]"}`}>{STATUS[status] ?? status}</span>;
}
