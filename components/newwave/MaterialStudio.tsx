"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useLoader } from "@/components/IFKLoader";
import { ClubLoader } from "@/components/newwave/ClubLoader";
import { MerchGrid } from "@/components/newwave/MerchGrid";
import { type PackClub, PackView } from "@/components/newwave/PackView";
import type { Saved } from "@/components/newwave/studio/StudioButton";
import { type Made, makeAssets, makeMaterial, post, takePhotos } from "@/lib/newwave/buildPack";
import { NW_CATALOG, nwProduct } from "@/lib/newwave/catalog";
import type { Customized } from "@/lib/newwave/marking";
import { genitive } from "@/lib/newwave/newsletterHtml";
import type { PackAssets, PackPhoto } from "@/lib/newwave/store";
import type { Concept, RuleCheck, Signal } from "@/lib/types";

type Suggestion = Concept & { checks: RuleCheck[] };

const fmtDay = (iso: string) => new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00Z`));

function Steps({ stage }: { stage: number }) {
  const labels = ["Tillfälle", "Motiv", "Tryckfil och inlägg", "Godkännande"];
  return (
    <div>
      <ol className="grid grid-cols-4 gap-2">
        {labels.map((l, i) => (
          <li key={l} className="min-w-0" aria-current={i === stage ? "step" : undefined}>
            <div className={`h-[3px] rounded-full transition-colors duration-300 ${i <= stage ? "bg-[var(--m-accent)]" : "bg-[var(--m-line-2)]"}`} />
            <div className={`m-oga-utan mt-2.5 hidden truncate sm:block ${i === stage ? "text-[var(--m-ink)]" : ""}`}>{l}</div>
          </li>
        ))}
      </ol>
      <div className="m-oga-utan mt-2.5 text-[var(--m-ink)] sm:hidden">
        {stage + 1} av {labels.length} · {labels[stage]}
      </div>
    </div>
  );
}

export function MaterialStudio({
  clubId,
  clubName,
  footer,
  primary,
  pack,
  shopName,
  occasions,
  initialId,
  loaderLines,
  loaderDone,
  from,
  approveBase = "/newwave/klubb/godkann",
}: {
  clubId: string;
  clubName: string;
  footer: string;
  primary: string;
  /** Klubbens konton och färger, för att visa inläggen som de publiceras. */
  pack: PackClub;
  shopName: string;
  occasions: Signal[];
  initialId?: string;
  loaderLines?: string[];
  loaderDone?: string;
  /** Avsändare när någon annan än klubben skapar materialet, t.ex. "Craft". */
  from?: string;
  /** Var klubbens godkännandesida ligger; null när klubben saknar dashboard i hubben. */
  approveBase?: string | null;
}) {
  const loader = useLoader();
  const router = useRouter();
  const [signal, setSignal] = useState<Signal | null>(() => occasions.find((o) => o.id === initialId) ?? null);
  const [custom, setCustom] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [made, setMade] = useState<Made | null>(null);
  /** Produkter som anpassats i designstudion innan materialet skickats. */
  const [customized, setCustomized] = useState<Record<string, Omit<Customized, "mockupUrl">>>({});
  const [assets, setAssets] = useState<PackAssets | null>(null);
  const [photos, setPhotos] = useState<PackPhoto[] | null>(null);
  const [assetError, setAssetError] = useState(false);
  const runId = useRef(0);
  const assetRun = useRef(0);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState<null | "concepts" | "making" | "sending">(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const started = useRef(false);

  const stage = sent ? 3 : made ? 2 : suggestions.length || busy === "concepts" ? 1 : 0;

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
      if (kind !== "sending") loader.done();
    } catch (e) {
      loader.fail();
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const suggest = (s: Signal) =>
    run("concepts", async () => {
      setSignal(s);
      setSuggestions([]);
      setMade(null);
      setSent(null);
      loader.start(`Tar fram motiv till ${s.title}`, 92, 22000);
      const res = await post<{ concepts: Suggestion[] }>("/api/v1/concepts", { clubId, signals: [s], count: 3, hub: true });
      setSuggestions(res.concepts);
    });

  useEffect(() => {
    if (started.current || !signal) return;
    started.current = true;
    void suggest(signal);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const make = (concept: Concept, note?: string) =>
    run("making", async () => {
      if (!signal) return;
      const id = ++runId.current;
      setAssets(null);
      setPhotos(null);
      setAssetError(false);
      loader.start("Designagenten ritar motivet", 58, 45000);
      const result = await makeMaterial({ clubId, concept, signal, footer, primary, note, stage: loader.stage });
      setMade(result);
      setCustomized({});
      setFeedback("");
      buildAssets(result);
      takePhotos(clubId, concept, result.printFiles).then((p) => runId.current === id && setPhotos(p));
    });

  const buildAssets = (m: Made) => {
    const id = ++assetRun.current;
    const mine = () => assetRun.current === id;
    makeAssets({ made: m, primary, accent: pack.colors.accent, shopName })
      .then((a) => mine() && setAssets(a))
      .catch(() => mine() && setAssetError(true));
  };

  /** En produkt har anpassats i designstudion: ny bild i rutnätet, i kanalbilderna och i det som skickas. */
  const customize = (productId: string, s: Saved) => {
    if (!made) return;
    const next = { ...made, photos: { ...made.photos, [productId]: s.mockupUrl }, mockups: { ...made.mockups, [productId]: s.mockupUrl } };
    setMade(next);
    setCustomized((c) => ({ ...c, [productId]: { design: s.design, color: s.color } }));
    if (sent) return;
    setAssets(null);
    setAssetError(false);
    buildAssets(next);
  };

  const send = () =>
    run("sending", async () => {
      if (!made) return;
      const { approval } = await post<{ approval: { id: string } }>("/api/v1/newwave/approvals", {
        clubId,
        concept: made.concept,
        previewUrl: made.printFiles.light,
        printFiles: made.printFiles,
        mockups: made.mockups,
        designs: customized,
        from,
        content: { instagram: made.content.instagram, facebook: made.content.facebook, newsletter: made.content.newsletter, banner: made.content.banner, tiktok: made.content.tiktok, plan: made.content.plan },
        assets: assets ?? undefined,
        photos: photos ?? undefined,
        shopUrl: made.shopUrl,
      });
      setSent(approval.id);
      router.refresh();
    });

  const addCustom = () => {
    const title = custom.trim();
    if (title.length < 2) return;
    void suggest({ id: `custom-${Date.now()}`, kind: "custom", title, detail: title });
  };

  return (
    <div className="grid gap-[14px]">
      <ClubLoader state={loader.state} crestUrl={`/api/v1/brand/${clubId}/skold-farg.png`} lines={loaderLines} doneLine={loaderDone} wide />
      <Steps stage={stage} />

      <section className="m-kort mt-2 grid gap-4 p-5 sm:p-6">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {occasions.slice(0, 8).map((o) => {
            const on = signal?.id === o.id;
            return (
              <button
                key={o.id}
                type="button"
                disabled={busy !== null}
                onClick={() => suggest(o)}
                aria-pressed={on}
                title={o.title}
                className={`flex h-[60px] w-full min-w-0 flex-col items-center justify-center gap-1 rounded-[var(--m-r-sm)] px-3 text-[14px] font-semibold leading-tight transition-colors duration-200 disabled:opacity-50 ${on ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "shadow-[inset_0_0_0_1px_var(--m-line-2)] hover:bg-[var(--m-hov)]"}`}
              >
                <span className="max-w-full truncate">{o.title.split(" – ")[0]}</span>
                {o.date ? <span className={`text-[12px] font-medium ${on ? "opacity-60" : "text-[var(--m-muted)]"}`}>{fmtDay(o.date)}</span> : null}
              </button>
            );
          })}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addCustom();
          }}
        >
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Något eget? T.ex. Åsa Cupen 2026" aria-label="Eget tillfälle" className="m-in min-w-0 flex-1 rounded-[var(--m-r-pill)] px-5 text-[16px] sm:text-[14.5px]" />
          <button type="submit" className="m-knapp shrink-0" disabled={busy !== null || custom.trim().length < 2}>
            Föreslå
          </button>
        </form>
      </section>

      {error ? (
        <p role="alert" className="m-fel rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] p-4">
          {error}
        </p>
      ) : null}

      {suggestions.length && !made ? (
        <section className="mt-4 grid gap-[14px]">
          <h2 className="m-rubrik2">Välj motiv</h2>
          <div className="grid gap-[14px] sm:grid-cols-3">
            {suggestions.map((s, i) => {
              const ok = s.checks.every((c) => c.ok);
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={busy !== null || !ok}
                  onClick={() => make(s)}
                  style={{ "--i": i } as React.CSSProperties}
                  className="m-kort m-kort-lyft m-upp group flex min-w-0 flex-col p-6 text-left disabled:opacity-60"
                >
                  <p className="text-[22px] font-extrabold leading-[1.05] tracking-[-0.04em] [overflow-wrap:anywhere]">{s.slogan}</p>
                  <p className="m-dam mt-3 flex-1">{s.story}</p>
                  <p className="m-oga-utan mt-4 leading-relaxed">{s.products.map((id) => NW_CATALOG.find((p) => p.id === id)?.name).filter(Boolean).join(" · ")}</p>
                  {ok ? (
                    <span className="m-knapp-tyst m-liten mt-5 self-start group-hover:bg-[var(--m-ink)] group-hover:text-[var(--m-on-ink)]">Gör tryckfil</span>
                  ) : (
                    <span className="m-marke m-rod mt-5">Bryter mot regelboken</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {made ? (
        <section className="mt-4 grid gap-[14px]">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h2 className="min-w-0 text-[26px] font-extrabold leading-[1.05] tracking-[-0.045em] [overflow-wrap:anywhere]">{made.concept.slogan}</h2>
            <p className="flex items-center gap-2.5">
              <span className={made.artwork.passed ? "m-marke m-gron" : "m-marke m-orange"}>{made.artwork.passed ? "Godkänd mot regelboken" : "Granskaren hade anmärkningar"}</span>
              <span className="m-dam">{made.artwork.attempts} försök</span>
            </p>
          </div>
          <MerchGrid
            title={made.concept.slogan}
            printUrl={made.preview.light}
            art={made.preview}
            products={made.concept.products.flatMap((id) => {
              const p = nwProduct(id);
              return p && made.photos[id] ? [{ id, name: p.name.split(",")[0], priceSek: p.priceSek, mockupUrl: made.photos[id], custom: customized[id] }] : [];
            })}
            target={sent ? { kind: "approval", clubId, approvalId: sent } : undefined}
            onSaved={customize}
          />

          <PackView
            club={pack}
            slogan={made.concept.slogan}
            content={made.content}
            assets={assets}
            photos={photos}
            products={made.concept.products.flatMap((id) => {
              const p = nwProduct(id);
              return p && made.mockups[id] ? [{ name: p.name.split(",")[0], priceSek: p.priceSek, mockupUrl: made.mockups[id] }] : [];
            })}
            shopUrl={made.shopUrl}
            printUrl={made.printFiles.light}
          />
          {assetError ? <p className="m-fel">Kanalbilderna kunde inte byggas – texterna och produktbilderna går ändå att skicka.</p> : null}

          {sent ? (
            <div className="m-kort flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <span className="m-marke m-gron">Skickat för godkännande</span>
                <p className="m-dam mt-2">{from ? `${genitive(clubName)} kansli ser det under Att godkänna.` : "Kansliet ser det under Att godkänna."}</p>
              </div>
              {approveBase ? (
                <Link href={`${approveBase}/${sent}`} className="m-knapp shrink-0">
                  {from ? "Se det som klubben ser det" : "Granska nu"}
                </Link>
              ) : null}
            </div>
          ) : (
            <div className="m-kort flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <button type="button" className="m-knapp justify-center" disabled={busy !== null || photos === null || (!assets && !assetError)} onClick={send}>
                {busy === "sending" ? "Skickar…" : photos === null || (!assets && !assetError) ? "Fotografen jobbar…" : "Skicka för godkännande"}
              </button>
              <form
                className="flex min-w-0 flex-1 gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (feedback.trim().length > 2) void make(made.concept, feedback.trim());
                }}
              >
                <input value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Ändra något? T.ex. större boll" aria-label="Feedback till Designagenten" className="m-in min-w-0 flex-1 rounded-[var(--m-r-pill)] text-[16px] sm:text-[14.5px]" />
                <button type="submit" className="m-knapp-tyst shrink-0" disabled={busy !== null || feedback.trim().length < 3}>
                  Gör om
                </button>
              </form>
            </div>
          )}
          {!sent ? (
            <button type="button" className="m-lank justify-self-start text-[var(--m-muted)]" onClick={() => setMade(null)} disabled={busy !== null}>
              ← Välj ett annat motiv
            </button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
