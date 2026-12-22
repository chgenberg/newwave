"use client";

/* eslint-disable @next/next/no-img-element -- mockupen ritas av servern */
import { useEffect, useId, useState } from "react";
import type { ShopProductView } from "@/app/api/v1/craft/products/view";
import { Ruta } from "@/components/newwave/mall/Ruta";
import type { TryckInfo } from "@/lib/poc/justering";
import { justeringParam, rensaJustering } from "@/lib/tryck/justering";

const tal = (v: number) => v.toLocaleString("sv-SE", { maximumFractionDigits: 1 });

/**
 * Trycket på en klubbprodukt (krav 3.3): storleken och platsen inom New Waves godkända yta, med mockupen, måtten som
 * i tryckfilen och kontrollen av platsen. Sparas bara när platsen klarar kontrollen.
 */
export function JusteraTryck({ produkt, onStang, onSparad }: { produkt: ShopProductView | null; onStang: () => void; onSparad: (p: ShopProductView) => void }) {
  return (
    <Ruta titel={produkt ? produkt.title : ""} bred extra="md:w-[min(880px,calc(100vw-24px))]" oppen={Boolean(produkt)} onStang={onStang}>
      {produkt?.tryck ? <Innehall key={produkt.id} produkt={produkt} tryck={produkt.tryck} onSparad={onSparad} /> : null}
    </Ruta>
  );
}

function Innehall({ produkt, tryck, onSparad }: { produkt: ShopProductView; tryck: NonNullable<ShopProductView["tryck"]>; onSparad: (p: ShopProductView) => void }) {
  const start = { skala: tryck.justering?.skala ?? 1, x: tryck.justering?.x ?? 0, y: tryck.justering?.y ?? tryck.startY };
  const [j, setJ] = useState(start);
  const [info, setInfo] = useState<TryckInfo | null>(null);
  const [fel, setFel] = useState<string | null>(null);
  const [sparar, setSparar] = useState(false);
  const [bild, setBild] = useState(produkt.mockupUrl);
  const [laddar, setLaddar] = useState(false);

  // Justeringen som den sparas: utan det som är som förut (höjdledens standard räknas som ingen ändring).
  const rensad = rensaJustering({ skala: j.skala, x: j.x, ...(Math.abs(j.y - tryck.startY) > 0.004 ? { y: j.y } : {}) });
  const param = justeringParam(rensad);
  const andrad = param !== justeringParam(tryck.justering);

  useEffect(() => {
    let med = true;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/v1/craft/products/${produkt.id}/tryck${param ? `?j=${param}` : ""}`).catch(() => null);
      const svar = (await r?.json().catch(() => null)) as (TryckInfo & { error?: string }) | null;
      if (!med) return;
      if (!r?.ok || !svar || svar.error) return setFel(svar?.error ?? "Trycket gick inte att räkna ut.");
      setFel(null);
      setInfo(svar);
      if (svar.mockupUrl !== bild) {
        setLaddar(true);
        setBild(svar.mockupUrl);
      }
    }, 280);
    return () => {
      med = false;
      clearTimeout(t);
    };
    // bild ändras av effekten själv
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produkt.id, param]);

  async function spara() {
    setSparar(true);
    setFel(null);
    const r = await fetch(`/api/v1/craft/products/${produkt.id}/tryck`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ justering: rensad }) }).catch(() => null);
    const svar = (await r?.json().catch(() => null)) as { product?: ShopProductView; error?: string } | null;
    setSparar(false);
    if (!r?.ok || !svar?.product) return setFel(svar?.error ?? "Kunde inte spara trycket.");
    onSparad(svar.product);
  }

  const stoppad = Boolean(info?.problem.length);
  return (
    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_300px] md:gap-7">
      {/* Plagget står kvar medan reglagen dras: bredvid dem på datorn, överst på telefonen. */}
      <div className="sticky -top-7 z-10 -mx-1 bg-[var(--m-surface)] px-1 pb-2 max-md:-mt-2 md:top-0 md:pb-0">
      <div className={`m-bild mx-auto aspect-square max-md:max-w-[min(100%,38vh)] shadow-[inset_0_0_0_1px_var(--m-line)] ${laddar ? "m-vanta" : ""}`}>
        <img src={bild.replace(/([?&])s=\d+/, "$1s=800")} alt={produkt.title} onLoad={() => setLaddar(false)} onError={() => setLaddar(false)} data-tryck-bild />
      </div>
      </div>
      <div className="grid gap-4">
      <Reglage etikett="Storlek" min={0.3} max={1} steg={0.01} varde={j.skala} visa={`${Math.round(j.skala * 100)} %`} onVal={(skala) => setJ((v) => ({ ...v, skala }))} />
      <Reglage etikett="Sidled" min={-1} max={1} steg={0.02} varde={j.x} visa={j.x === 0 ? "Mitten" : j.x < 0 ? "Vänster" : "Höger"} onVal={(x) => setJ((v) => ({ ...v, x }))} />
      <Reglage etikett="Höjdled" min={-1} max={1} steg={0.02} varde={j.y} visa={j.y <= -0.99 ? "Överst" : j.y >= 0.99 ? "Nederst" : j.y === 0 ? "Mitten" : j.y < 0 ? "Högre" : "Lägre"} onVal={(y) => setJ((v) => ({ ...v, y }))} />
      <dl className="m-uppgifter">
        <div>
          <dt>Yta</dt>
          <dd>{info?.yta ?? "–"}</dd>
        </div>
        <div>
          <dt>Trycket</dt>
          <dd className="tabular-nums" data-tryck-matt>
            {info ? `${tal(info.breddCm)} × ${tal(info.hojdCm)} cm` : "–"}
          </dd>
        </div>
        <div>
          <dt>Från mitten</dt>
          <dd className="tabular-nums">{info ? `${tal(info.franMittenCm)} cm` : "–"}</dd>
        </div>
        <div>
          <dt>Från överkanten</dt>
          <dd className="tabular-nums">{info ? `${tal(info.franOverkantCm)} cm` : "–"}</dd>
        </div>
      </dl>
      {info?.problem.length ? (
        <ul className="grid gap-1">
          {info.problem.map((x) => (
            <li key={x} role="alert" className="m-fel">
              {x}
            </li>
          ))}
        </ul>
      ) : null}
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="m-knapp" disabled={!andrad || sparar || stoppad || !info} onClick={spara} data-tryck-spara>
          {sparar ? "Sparar…" : "Spara"}
        </button>
        <button type="button" className="m-knapp-tyst" disabled={sparar || (j.skala === 1 && j.x === 0 && j.y === tryck.startY)} onClick={() => setJ({ skala: 1, x: 0, y: tryck.startY })}>
          Standardplatsen
        </button>
      </div>
      </div>
    </div>
  );
}

export function Reglage({ etikett, min, max, steg, varde, visa, onVal }: { etikett: string; min: number; max: number; steg: number; varde: number; visa: string; onVal: (v: number) => void }) {
  const id = useId();
  return (
    <div className="m-falt">
      <label htmlFor={id} className="flex items-center justify-between">
        {etikett} <span className="tabular-nums">{visa}</span>
      </label>
      <input id={id} type="range" min={min} max={max} step={steg} value={varde} onChange={(e) => onVal(Number(e.target.value))} className="w-full accent-[var(--m-ink)]" />
    </div>
  );
}
