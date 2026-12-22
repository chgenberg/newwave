"use client";

import { useEffect, useState } from "react";
import { BARA_API_PLAGG } from "@/lib/poc/urval";
import { createPortal } from "react-dom";
import { Kryss } from "@/components/newwave/mall/Ruta";
import { nwProduct } from "@/lib/newwave/catalog";
import { artZone, maxCmIn, METHOD_INFO, methodsFor } from "@/lib/newwave/marking";
import { type SocialKind, SMALL_PRINT_CM, type WordmarkSpec, wordmarkExportUrl, wordmarkSocialUrlNu, wordmarkUrlNu } from "@/lib/newwave/wordmark/spec";
import { isBackTemplate } from "@/lib/newwave/wordmark/templates";
import type { LabClub } from "./WordmarkLab";

type Ink = { hex: string; name: string; pantone: string; detail?: string };
type PrintInfo = { method: string; placement: string; sizeMm: number[]; inks: Ink[]; facts: { label: string; value: string }[]; notes: string[]; colors: number; prices: { qty: number; each: number; setup: number }[]; files: { name: string; label: string; format: string }[] };

// Kepsen broderas, och broderat är dolt i flödet just nu (lib/poc/urval.ts): den och brodyrfilen visas inte, men finns kvar.
const GARMENTS = [
  { product: "p001", label: "Vit t-shirt" },
  { product: "p002", label: "Svart t-shirt" },
  { product: "p004", label: "Svart hoodie" },
  ...(BARA_API_PLAGG ? [] : [{ product: "p011", label: "Keps" }]),
];
const EXPORTS = (["screentryck", "brodyr", "transfer", "dtg"] as const).filter((m) => !(BARA_API_PLAGG && m === "brodyr"));
const SOCIAL: { kind: SocialKind; label: string }[] = [
  { kind: "profil", label: "Profilbild" },
  { kind: "banner", label: "Omslagsbild" },
  { kind: "story", label: "Story" },
  { kind: "anim", label: "Animerad SVG" },
];
const kr = (n: number) => `${new Intl.NumberFormat("sv-SE").format(n)} kr`;
const BOX = "relative grid aspect-[4/3] place-items-center overflow-hidden rounded-[var(--m-r-sm)] shadow-[inset_0_0_0_1px_var(--m-line)]";
const IMG = "absolute inset-0 h-full w-full object-contain p-[9%]";

/** Allt om ett wordmark för en klubb: stor och liten version, tryckfiler med Pantone, stygn och pris, och de digitala formaten. */
export function WordmarkDetail({ spec, name, club, onClose }: { spec: WordmarkSpec; name: string; club: LabClub; onClose: () => void }) {
  const [garment, setGarment] = useState(GARMENTS[0].product);
  const product = nwProduct(garment)!;
  const methods = EXPORTS.filter((m) => methodsFor(product).includes(m));
  const [method, setMethod] = useState<string>("screentryck");
  const m = methods.find((x) => x === method) ?? methods[0];
  const max = maxCmIn(product, artZone(product, m, isBackTemplate(spec.template)), Infinity);
  const [cm, setCm] = useState(25);
  /** Det som står i fältet medan man skriver; bredden sätts först när fältet lämnas. */
  const [draft, setDraft] = useState<string | null>(null);
  const size = Math.min(cm, max);
  const commit = () => {
    if (draft !== null) setCm(Math.max(3, Math.min(max, Number(draft.replace(",", ".")) || 3)));
    setDraft(null);
  };
  const opts = { method: m, product: garment, cm: size, garment: product.garmentHex };
  const infoUrl = wordmarkExportUrl(spec, club.id, { ...opts, info: true });
  const [info, setInfo] = useState<{ url: string; data: PrintInfo | null } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    let live = true;
    fetch(infoUrl)
      .then((r) => (r.ok ? (r.json() as Promise<PrintInfo>) : null))
      .then((data) => live && setInfo({ url: infoUrl, data }))
      .catch(() => live && setInfo({ url: infoUrl, data: null }));
    return () => {
      live = false;
    };
  }, [infoUrl]);
  const ready = info?.url === infoUrl ? info.data : undefined;

  const rubrik = "m-oga-utan mb-3";
  return createPortal(
    <>
      <div className="m-skugga" aria-hidden onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={`${name} för ${club.name}`} className="m-ruta flex flex-col gap-8 [width:min(880px,calc(100vw-24px))]">
        <div className="m-rut-huvud mb-0 items-start">
          <div className="min-w-0">
            <p className="m-oga">{club.name}</p>
            <h2 className="m-rut-titel mt-3">{name}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Stäng" className="m-rund m-kryss">
            <Kryss />
          </button>
        </div>

        <section>
          <h3 className={rubrik}>Versioner</h3>
          <div className="grid grid-cols-2 gap-2.5 min-[700px]:grid-cols-4">
            {[
              { label: "Ljust plagg", bg: "bg-[var(--m-bild)]", src: wordmarkUrlNu(spec, club.id, "light", 800) },
              { label: "Mörkt plagg", bg: "bg-[#1C1C1E]", src: wordmarkUrlNu(spec, club.id, "dark", 800) },
              { label: `Litet tryck · ${SMALL_PRINT_CM} cm`, bg: "bg-[var(--m-bild)]", src: wordmarkUrlNu(spec, club.id, "light", 800, "png", SMALL_PRINT_CM) },
              { label: "Klubbfärg", bg: "bg-[var(--m-bild)]", src: wordmarkSocialUrlNu(spec, club.id, "profil") },
            ].map((v) => (
              <figure key={v.label} className="min-w-0">
                <div className={`${BOX} ${v.bg}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- ritas per klubb */}
                  <img src={v.src} alt={`${name}, ${v.label.toLowerCase()}`} className={v.label === "Klubbfärg" ? "absolute inset-0 h-full w-full object-contain" : IMG} />
                </div>
                <figcaption className="m-dam mt-1.5 truncate">{v.label}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section>
          <h3 className={rubrik}>Tryckfiler och pris</h3>
          <div className="flex flex-wrap items-center gap-2">
            <select value={garment} onChange={(e) => setGarment(e.target.value)} aria-label="Produkt" className="m-in w-auto pr-9">
              {GARMENTS.map((g) => (
                <option key={g.product} value={g.product}>
                  {g.label}
                </option>
              ))}
            </select>
            <div className="m-filter" role="group" aria-label="Metod">
              {methods.map((x) => (
                <button key={x} type="button" aria-pressed={m === x} onClick={() => setMethod(x)}>
                  {METHOD_INFO[x].label}
                </button>
              ))}
            </div>
            <label className="m-dam flex items-center gap-2">
              Bredd
              <input
                type="number"
                min={3}
                max={max}
                value={draft ?? size}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => e.key === "Enter" && commit()}
                className="m-in w-[84px] text-right"
              />
              cm
            </label>
          </div>

          {ready === undefined ? (
            <p className="m-dam m-vanta mt-4 pb-2">Gör tryckfilerna…</p>
          ) : ready === null ? (
            <p className="m-fel mt-4">Kunde inte göra tryckfilerna.</p>
          ) : (
            <div className="mt-4 grid gap-6 min-[760px]:grid-cols-2">
              <div className="min-w-0">
                {ready.inks.length ? (
                  <ul>
                    {ready.inks.map((i) => (
                      <li key={`${i.hex}-${i.pantone}`} className="flex min-h-[48px] items-center gap-3 border-t border-[var(--m-line)] py-2 first:border-t-0">
                        <span className="h-7 w-7 shrink-0 rounded-[8px] shadow-[inset_0_0_0_1px_var(--m-line)]" style={{ background: i.hex }} />
                        <span className="min-w-0 flex-1 truncate text-[14px]">
                          <span className="font-semibold">{i.pantone}</span> <span className="text-[var(--m-muted)]">· {i.name} · {i.hex}</span>
                        </span>
                        {i.detail ? <span className="m-dam shrink-0">{i.detail}</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="m-dam">Fyrfärg – inga separata färger.</p>
                )}
                <dl className="m-uppgifter mt-3">
                  {[{ label: "Placering", value: ready.placement }, ...ready.facts].map((f) => (
                    <div key={f.label}>
                      <dt>{f.label}</dt>
                      <dd className="text-[14px]">{f.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="min-w-0">
                <p className="m-oga-utan">Trycket per plagg</p>
                <table className="mt-2 w-full text-[14px]">
                  <tbody>
                    {ready.prices.map((p) => (
                      <tr key={p.qty} className="border-t border-[var(--m-line)] first:border-t-0">
                        <td className="py-2 text-[var(--m-muted)]">{p.qty} st</td>
                        <td className="m-num py-2 text-right font-semibold">{kr(p.each)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="m-dam mt-1">Inklusive startkostnad {kr(ready.prices[0]?.setup ?? 0)}, exklusive plagg och moms.</p>
                <a href={wordmarkExportUrl(spec, club.id, opts)} className="m-knapp mt-4">
                  Ladda ner tryckfiler (zip)
                </a>
                <p className="m-dam mt-2">{ready.files.map((f) => f.label).join(" · ")}</p>
              </div>
            </div>
          )}
        </section>

        <section>
          <h3 className={rubrik}>Digitalt</h3>
          <div className="grid grid-cols-2 items-start gap-2.5 min-[700px]:grid-cols-4">
            {SOCIAL.map((s) => {
              const src = wordmarkSocialUrlNu(spec, club.id, s.kind);
              return (
                <figure key={s.kind} className="min-w-0">
                  {/* eslint-disable-next-line @next/next/no-img-element -- ritas per klubb */}
                  <img src={src} alt={`${s.label} för ${club.name}`} loading="lazy" className="max-h-[220px] w-full rounded-[var(--m-r-sm)] bg-[var(--m-tint)] object-contain" />
                  <a href={src} download={`${club.id}-${spec.template}-${s.kind}.${s.kind === "anim" ? "svg" : "png"}`} className="m-lank mt-1.5 inline-block text-[13px]">
                    {s.label} ↓
                  </a>
                </figure>
              );
            })}
          </div>
        </section>
      </div>
    </>,
    document.body,
  );
}
