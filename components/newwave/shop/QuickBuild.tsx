"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Reseller } from "@/lib/newwave/reseller";
import { call } from "./api";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Pil } from "./MallDelar";
import { ResellerShare } from "./ShareShop";
import { ShopPreview } from "./ShopPreview";

const STEPS = ["Öppnar webbplatsen", "Hämtar loggan", "Läser av färgerna", "Skriver butikens texter", "Väljer sortiment och priser"];
const STEP_MS = 850;

/** Butiken när `step` steg är klara: varje klart steg lägger till det som hittats. */
function partial(target: Reseller, step: number): Reseller {
  const logo = step >= 2;
  return {
    ...target,
    name: logo ? target.name : "",
    logo: logo ? target.logo : undefined,
    logoDark: logo ? target.logoDark : undefined,
    theme: step >= 3 ? target.theme : { primary: "#1D1D1F", accent: "#8E8E93", background: "#F5F5F7" },
    texts: step >= 4 ? target.texts : { shopName: logo ? target.texts.shopName : "", tagline: "", heroTitle: "", heroText: "", about: "", email: "", phone: "" },
    products: step >= 5 ? target.products : [],
  };
}

/** Hela butiken från en webbadress på under en minut, medan förhandsvisningen byggs upp framför en. */
export function QuickBuild({ initial, ws }: { initial: Reseller; ws: string | null }) {
  const router = useRouter();
  const [site, setSite] = useState("");
  const [target, setTarget] = useState<Reseller | null>(null);
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(0);
  const [shop, setShop] = useState(initial);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const started = useRef(0);
  const done = Boolean(target) && step >= STEPS.length;

  useEffect(() => {
    if (!target || step >= STEPS.length) return;
    const t = setTimeout(() => {
      setStep((s) => s + 1);
      if (step === STEPS.length - 1) setSeconds(Math.max(1, Math.round((Date.now() - started.current) / 1000)));
    }, STEP_MS);
    return () => clearTimeout(t);
  }, [target, step]);

  useEffect(() => {
    if (done) router.refresh();
  }, [done, router]);

  const build = async (host: string) => {
    started.current = Date.now();
    setSite(host);
    setRunning(true);
    setTarget(null);
    setStep(0);
    setError("");
    setNote("");
    try {
      const r = await call<{ reseller: Reseller; note: string }>("/api/v1/newwave/reseller", { action: "import", website: host });
      setShop(r.reseller);
      setTarget(r.reseller);
      setNote(r.note);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte hämta webbplatsen");
    } finally {
      setRunning(false);
    }
  };

  const publish = async () => {
    setPublishing(true);
    try {
      setShop((await call<{ reseller: Reseller }>("/api/v1/newwave/reseller", { action: "publish" })).reseller);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte publicera");
    } finally {
      setPublishing(false);
    }
  };

  const building = running || (Boolean(target) && !done);
  const shown = target ? partial(target, step) : building ? partial(shop, 0) : shop;
  const live = shop.status === "publicerad";

  return (
    <div className="m-sida">
      {done ? (
        <Sidhuvud oga={`Klart på ${seconds} sekunder`} titel={live ? "Butiken är uppdaterad" : "Butiken är byggd"}>
          {!live ? (
            <button type="button" onClick={publish} disabled={publishing} className="m-knapp">
              {publishing ? "Publicerar…" : "Publicera butiken"}
            </button>
          ) : null}
        </Sidhuvud>
      ) : (
        <Sidhuvud oga="Försäljning" titel="Bygg butiken" />
      )}
      <div className="grid gap-[14px] xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="grid min-w-0 content-start gap-[14px]">
          {done ? (
            <>
              <div className="grid grid-cols-2 gap-[14px]">
                <div className="m-kort flex flex-col justify-between gap-6 p-[22px]">
                  <p className="m-oga">Produkter</p>
                  <p className="m-tal">{shop.products.length}</p>
                </div>
                <div className="m-kort flex flex-col justify-between gap-6 p-[22px]">
                  <p className="m-oga">Påslag</p>
                  <p className="m-tal">{shop.markup} %</p>
                </div>
              </div>
              {note ? (
                <p role="status" className="m-kort px-6 py-4 text-[14px]">
                  <span className="m-marke m-gul mr-2">Obs</span>
                  {note}
                </p>
              ) : null}
              {error ? (
                <p role="alert" className="m-fel">
                  {error}
                </p>
              ) : null}
              {live ? <ResellerShare shop={shop} ws={ws} /> : null}
              <Kort rubrik="Ändra">
                <ul>
                  <li>
                    <Link href="/newwave/shop/butiken/redigera?flik=hemsidan" className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px]">
                      <span className="font-semibold">Redigera hemsidan</span>
                      <span className="m-rund" aria-hidden>
                        <Pil />
                      </span>
                    </Link>
                  </li>
                  <li>
                    <Link href="/newwave/shop/butiken/redigera?flik=sortiment" className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px]">
                      <span className="font-semibold">Sortiment och priser</span>
                      <span className="m-rund" aria-hidden>
                        <Pil />
                      </span>
                    </Link>
                  </li>
                  <li>
                    <button type="button" onClick={() => setTarget(null)} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px]">
                      <span className="font-semibold">Bygg från en annan webbplats</span>
                      <span className="m-rund" aria-hidden>
                        <Pil />
                      </span>
                    </button>
                  </li>
                </ul>
              </Kort>
            </>
          ) : (
            <>
              <form
                className="m-kort grid gap-4 p-6"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (site.trim().length > 3) build(site.trim());
                }}
              >
                <div className="m-falt">
                  <label htmlFor="snabb-webbplats">Er webbplats</label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input id="snabb-webbplats" value={site} onChange={(e) => setSite(e.target.value)} placeholder="foretaget.se" className="min-w-0 sm:flex-1" disabled={building} />
                    <button type="submit" disabled={building || site.trim().length < 4} className="m-knapp shrink-0">
                      {building ? "Bygger…" : "Bygg butiken"}
                    </button>
                  </div>
                </div>
                {error ? (
                  <p role="alert" className="m-fel">
                    {error}
                  </p>
                ) : null}
              </form>

              <Kort>
                <ol aria-live="polite">
                  {STEPS.map((label, i) => {
                    const state = !building ? "idle" : i < step ? "done" : i === step ? "now" : "idle";
                    return (
                      <li key={label} className={`m-rad min-h-[56px] grid-cols-[28px_minmax(0,1fr)] text-[14.5px] ${i === 0 ? "border-t-0" : ""} ${state === "idle" ? "text-[var(--m-muted)]" : ""}`}>
                        <span className={`grid h-7 w-7 place-items-center rounded-full text-[11.5px] font-bold ${state === "done" ? "bg-[var(--m-accent)] text-[var(--m-on-accent)]" : "shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`}>
                          {state === "done" ? "✓" : state === "now" ? <span className="m-prick" /> : i + 1}
                        </span>
                        <span className="min-w-0">
                          {i === 0 && building ? `Öppnar ${site.trim()}` : label}
                          {i === 0 && running ? <span className="m-dam"> · kan ta en halv minut</span> : null}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </Kort>
              <p className="m-dam">
                Ingen webbplats?{" "}
                <Link href="/newwave/shop/butiken/redigera?flik=varumarke" className="m-lank underline underline-offset-4">
                  Ladda upp loggan i stället
                </Link>
              </p>
            </>
          )}
        </div>
        <div className="min-w-0 xl:sticky xl:top-6 xl:self-start">
          <ShopPreview shop={shown} />
        </div>
      </div>
    </div>
  );
}
