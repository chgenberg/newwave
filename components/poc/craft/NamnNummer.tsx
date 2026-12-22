"use client";

/* eslint-disable @next/next/no-img-element -- bilden ritas av servern */
import { useEffect, useId, useState } from "react";
import { useFar } from "@/components/newwave/Behorighet";
import { Ruta } from "@/components/newwave/mall/Ruta";
import type { NamnPlagg, NamnTypsnitt, Provning } from "@/lib/namn/installning";
import { FARGVAL, FARGVAL_NAMN, type Fargval, HOJD_CM, hojderPaYtan, type NamnDel, type NamnNummer as Val, STANDARD_HOJD_CM, standardY } from "@/lib/namn/regler";
import type { NamnVal } from "@/lib/namn/val";
import { Reglage } from "./JusteraTryck";

type Lage = { plagg: NamnPlagg[]; val: NamnVal[]; typsnitt: NamnTypsnitt[] };
type Vad = "namn" | "nummer";
const VAD: Record<Vad, string> = { namn: "Namn", nummer: "Nummer" };
const STANDARDTYPSNITT = "anton";
const tal = (v: number) => v.toLocaleString("sv-SE", { maximumFractionDigits: 1 });
const plats = (v: number, lag: string, hog: string) => (v === 0 ? "Mitten" : v < 0 ? lag : hog);

/** Namn och nummer på designens plagg (krav U1 2): av tills någon slår på det, för alla klubbar eller en. */
export function NamnNummer({ designId }: { designId: string }) {
  const far = useFar();
  if (!far.redigera && !far.publicera) return null;
  return (
    <Ruta knapp={{ label: "Namn och nummer", className: "m-knapp-tyst m-bred" }} titel="Namn och nummer" bred extra="md:w-[min(920px,calc(100vw-24px))]">
      <Hamta designId={designId} />
    </Ruta>
  );
}

function Hamta({ designId }: { designId: string }) {
  const [lage, setLage] = useState<Lage | null>(null);
  const [fel, setFel] = useState(false);
  const [sku, setSku] = useState("");
  const [klubb, setKlubb] = useState("");
  // Klubbarna där det sparade inte går att trycka, och vilken gång i ordningen det sparades (rutan läser då om det sparade).
  const [svar, setSvar] = useState<{ for: string; provning: Provning | null; nr: number }>({ for: "", provning: null, nr: 0 });
  useEffect(() => {
    let med = true;
    void fetch(`/api/v1/craft/designs/${designId}/namn`)
      .then((r) => (r.ok ? (r.json() as Promise<Lage>) : Promise.reject(new Error())))
      .then((l) => med && setLage(l))
      .catch(() => med && setFel(true));
    return () => {
      med = false;
    };
  }, [designId]);
  if (fel) return <p className="m-fel" role="alert">Namn och nummer gick inte att hämta.</p>;
  if (!lage) return <div className="m-vanta relative h-[60px]" aria-hidden />;
  const plagg = lage.plagg.find((p) => p.sku === sku) ?? lage.plagg[0];
  if (!plagg) return <p className="m-tomt">Skapa klubbarnas plagg med tryck först.</p>;
  const egen = klubb ? lage.val.find((v) => v.sku === plagg.sku && v.clubId === klubb) : undefined;
  const alla = lage.val.find((v) => v.sku === plagg.sku && !v.clubId);
  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Valj etikett="Plagg" varde={plagg.sku} onVal={(v) => { setSku(v); setKlubb(""); }} val={lage.plagg.map((p) => [p.sku, p.namn])} data="namn-plagg" />
        <Valj etikett="Klubbar" varde={klubb} onVal={setKlubb} val={[["", plagg.klubbar.length === 1 ? "Alla" : `Alla ${plagg.klubbar.length} klubbar`], ...plagg.klubbar.map((k): [string, string] => [k.id, `${k.namn}${lage.val.some((v) => v.sku === plagg.sku && v.clubId === k.id) ? " – egen" : ""}`])]} data="namn-klubb" />
      </div>
      <Installning key={`${plagg.sku}|${klubb}|${svar.nr}`} designId={designId} plagg={plagg} klubb={klubb} sparat={(egen ?? alla)?.val ?? null} egen={Boolean(egen)} allas={Boolean(alla)} typsnitt={lage.typsnitt} svar={svar.for === `${plagg.sku}|${klubb}` ? svar.provning : null} onSparat={(l, provning) => {
        setLage(l);
        setSvar((s) => ({ for: `${plagg.sku}|${klubb}`, provning, nr: s.nr + 1 }));
      }} />
    </div>
  );
}

function Installning({ designId, plagg, klubb, sparat, egen, allas, typsnitt, svar, onSparat }: { designId: string; plagg: NamnPlagg; klubb: string; sparat: Val | null; egen: boolean; /** Alla klubbar har en inställning som klubben kan följa. */ allas: boolean; typsnitt: NamnTypsnitt[]; svar: Provning | null; onSparat: (l: Lage, provning: Provning | null) => void }) {
  const [val, setVal] = useState<Val | null>(sparat);
  const [prov, setProv] = useState({ namn: "Andersson", nummer: "10" });
  const [bild, setBild] = useState<string | null>(null);
  const [fel, setFel] = useState<string | null>(null);
  const [laddar, setLaddar] = useState(false);
  const [sparar, setSparar] = useState(false);
  const url = `/api/v1/craft/designs/${designId}/namn`;
  const vald = klubb ? plagg.klubbar.find((k) => k.id === klubb) : plagg.klubbar[0];
  const cp = vald?.cp;
  const andrad = JSON.stringify(val) !== JSON.stringify(sparat);
  const text = JSON.stringify(val);

  // Bilden av plagget med namnet, som servern trycker det: samma prövning som när det sparas och beställs.
  useEffect(() => {
    if (!cp || text === "null") return;
    let med = true;
    let egenUrl: string | null = null;
    const t = setTimeout(async () => {
      setLaddar(true);
      const v = JSON.parse(text) as Val;
      const q = new URLSearchParams({ cp, val: text, ...(v.namn ? { namn: prov.namn } : {}), ...(v.nummer ? { nummer: prov.nummer } : {}) });
      const r = await fetch(`${url}?${q}`).catch(() => null);
      if (!med) return;
      setLaddar(false);
      if (!r?.ok) return setFel(((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Bilden gick inte att göra.");
      egenUrl = URL.createObjectURL(await r.blob());
      if (!med) return URL.revokeObjectURL(egenUrl);
      setFel(null);
      setBild(egenUrl);
    }, 350);
    return () => {
      med = false;
      clearTimeout(t);
    };
  }, [cp, text, prov.namn, prov.nummer, url]);
  useEffect(() => () => void (bild && URL.revokeObjectURL(bild)), [bild]);

  const satt = (vad: Vad, d: NamnDel | undefined) => {
    setFel(null);
    setVal((v) => {
      const ny = { ...v, [vad]: d };
      if (!d) delete ny[vad];
      return ny.namn || ny.nummer ? (ny as Val) : null;
    });
  };
  /** Lägger delen på ytan i en storlek som ryms, tillsammans med den andra när den redan ligger där. Falskt när de inte ryms ihop. */
  const lagg = (vad: Vad, d: NamnDel): boolean => {
    const annan: Vad = vad === "namn" ? "nummer" : "namn";
    const andra = val?.[annan]?.yta === d.yta ? val[annan] : undefined;
    const h = hojderPaYtan(plagg.ytor.find((y) => y.id === d.yta)?.hojdCm ?? 10, { [vad]: d.hojdCm, ...(andra ? { [annan]: andra.hojdCm } : {}) });
    if (!h) return false;
    satt(vad, { ...d, hojdCm: h[vad]!, ...(andra ? { x: andra.x, y: andra.y } : {}) });
    if (andra) satt(annan, { ...andra, hojdCm: h[annan]! });
    return true;
  };
  const pa = (vad: Vad) => {
    const andra = val?.[vad === "namn" ? "nummer" : "namn"];
    // Den största ytan först: hela ryggen, eller den som det andra redan ligger på. Ryms de inte ihop får det en egen.
    const ny = (yta: string): NamnDel => ({ yta: yta as NamnDel["yta"], typsnitt: andra?.typsnitt ?? STANDARDTYPSNITT, ...(andra?.klubbens ? { klubbens: true } : {}), farg: andra?.farg ?? "auto", hojdCm: STANDARD_HOJD_CM[vad] });
    const egen = plagg.ytor.find((y) => y.id !== andra?.yta) ?? plagg.ytor[0];
    if (!lagg(vad, ny(andra?.yta ?? plagg.ytor[0].id))) lagg(vad, ny(egen.id));
  };
  const bytYta = (vad: Vad, yta: NamnDel["yta"]) => {
    const d = { ...val![vad]!, yta, x: undefined, y: undefined };
    // Ryms de inte ihop ligger storleken kvar, och servern säger vad som är fel.
    if (!lagg(vad, d)) satt(vad, d);
  };

  async function spara(v: Val | null | "alla") {
    setSparar(true);
    setFel(null);
    const r = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sku: plagg.sku, ...(klubb ? { klubb } : {}), val: v }) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as (Lage & { provning?: Provning; error?: string }) | null;
    setSparar(false);
    if (!r?.ok || !j?.plagg) return setFel(j?.error ?? "Kunde inte spara.");
    onSparat(j, j.provning ?? null);
  }

  const delar = (["namn", "nummer"] as const).filter((x) => val?.[x]);
  // Namn och nummer på samma yta trycks som ett: platsen är gemensam.
  const samma = val?.namn && val.nummer && val.namn.yta === val.nummer.yta;
  const flytta = (vad: Vad, d: Partial<Pick<NamnDel, "x" | "y">>) => setVal((v) => (v ? { ...v, ...(samma ? { namn: { ...v.namn!, ...d }, nummer: { ...v.nummer!, ...d } } : { [vad]: { ...v[vad]!, ...d } }) } : v));

  return (
    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_330px] md:gap-7" data-namnval>
      <div className="sticky -top-7 z-10 -mx-1 grid gap-3 bg-[var(--m-surface)] px-1 pb-2 md:top-0 md:pb-0">
        <div className={`m-bild relative mx-auto aspect-square w-full max-md:max-w-[min(100%,38vh)] shadow-[inset_0_0_0_1px_var(--m-line)] ${laddar ? "m-vanta" : ""}`}>
          {val && bild ? <img src={bild} alt={`${plagg.namn} med namn och nummer`} data-namnbild /> : vald ? <img src={vald.bild} alt={plagg.namn} /> : null}
        </div>
        {delar.length ? (
          <div className="mx-auto flex w-full gap-2 max-md:max-w-[min(100%,38vh)]">
            {val?.namn ? <input value={prov.namn} onChange={(e) => setProv((p) => ({ ...p, namn: e.target.value }))} aria-label="Namn på bilden" maxLength={20} className="m-in min-w-0 flex-1" /> : null}
            {val?.nummer ? <input value={prov.nummer} onChange={(e) => setProv((p) => ({ ...p, nummer: e.target.value.replace(/\D/g, "").slice(0, 2) }))} aria-label="Nummer på bilden" inputMode="numeric" className="m-in w-[72px]" /> : null}
          </div>
        ) : null}
        {fel ? (
          <p role="alert" className="m-fel" data-namnfel>
            {fel}
          </p>
        ) : null}
      </div>
      <div className="grid gap-5">
        {(["namn", "nummer"] as const).map((vad) => (
          <section key={vad} className="grid gap-3" aria-label={VAD[vad]}>
            <label className="flex items-center justify-between gap-3">
              <span className="m-rubrik2 text-[17px]">{VAD[vad]}</span>
              <button type="button" role="switch" aria-checked={Boolean(val?.[vad])} aria-label={VAD[vad]} className="m-brytare" onClick={() => (val?.[vad] ? satt(vad, undefined) : pa(vad))} data-namn-pa={vad} />
            </label>
            {val?.[vad] ? <Del vad={vad} d={val[vad]} plagg={plagg} typsnitt={typsnitt} onVal={(d) => satt(vad, d)} onYta={(yta) => bytYta(vad, yta)} /> : null}
            {val?.[vad] && !(samma && vad === "namn") ? (
              <>
                <Reglage etikett="Höjdled" min={-1} max={1} steg={0.05} varde={val[vad].y ?? standardY(val[vad].yta)} visa={plats(val[vad].y ?? standardY(val[vad].yta), "Högre", "Lägre")} onVal={(y) => flytta(vad, { y })} />
                <Reglage etikett="Sidled" min={-1} max={1} steg={0.05} varde={val[vad].x ?? 0} visa={plats(val[vad].x ?? 0, "Vänster", "Höger")} onVal={(x) => flytta(vad, { x })} />
              </>
            ) : null}
          </section>
        ))}
        {val?.namn ? (
          <div className="m-filter justify-self-start" role="group" aria-label="Bokstäver">
            <button type="button" aria-pressed={!val.somSkrivet} onClick={() => setVal((v) => (v ? { ...v, somSkrivet: undefined } : v))}>
              VERSALER
            </button>
            <button type="button" aria-pressed={Boolean(val.somSkrivet)} onClick={() => setVal((v) => (v ? { ...v, somSkrivet: true } : v))}>
              Som det skrivs
            </button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="m-knapp" disabled={!andrad || sparar} onClick={() => spara(val)} data-namn-spara>
            {sparar ? "Sparar…" : "Spara"}
          </button>
          {klubb && egen ? (
            <button type="button" className="m-knapp-tyst" disabled={sparar} onClick={() => spara("alla")} data-namn-alla>
              {allas ? "Som för alla klubbar" : "Ta bort klubbens egna"}
            </button>
          ) : null}
        </div>
        {svar?.problem.length ? (
          <ul className="grid gap-1" data-namnproblem>
            {svar.problem.map((p) => (
              <li key={p.klubb} className="m-fel">
                {p.klubb}: {p.fel}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function Del({ vad, d, plagg, typsnitt, onVal, onYta }: { vad: Vad; d: NamnDel; plagg: NamnPlagg; typsnitt: NamnTypsnitt[]; onVal: (d: NamnDel) => void; onYta: (yta: NamnDel["yta"]) => void }) {
  const yta = plagg.ytor.find((y) => y.id === d.yta);
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Valj etikett="Plats" varde={d.yta} onVal={(v) => onYta(v as NamnDel["yta"])} val={plagg.ytor.map((y) => [y.id, y.namn])} data={`namn-yta-${vad}`} />
        <Valj etikett="Färg" varde={d.farg} onVal={(v) => onVal({ ...d, farg: v as Fargval })} val={FARGVAL.map((f) => [f, FARGVAL_NAMN[f]])} data={`namn-farg-${vad}`} />
      </div>
      <Valj etikett="Typsnitt" varde={d.typsnitt} onVal={(v) => onVal({ ...d, typsnitt: v })} val={typsnitt.map((t) => [t.id, t.namn])} data={`namn-typsnitt-${vad}`} />
      <label className="flex cursor-pointer items-center gap-3 text-[13.5px]">
        <input type="checkbox" checked={Boolean(d.klubbens)} onChange={(e) => onVal({ ...d, klubbens: e.target.checked || undefined })} className="h-[18px] w-[18px] accent-[var(--m-ink)]" />
        Klubbens eget när det finns
      </label>
      <Reglage etikett="Storlek" min={HOJD_CM[vad][0]} max={Math.min(HOJD_CM[vad][1], Math.max(HOJD_CM[vad][0], Math.floor((yta?.hojdCm ?? 30) * 2) / 2))} steg={0.5} varde={d.hojdCm} visa={`${tal(d.hojdCm)} cm`} onVal={(hojdCm) => onVal({ ...d, hojdCm })} />
    </>
  );
}

function Valj({ etikett, varde, onVal, val, data }: { etikett: string; varde: string; onVal: (v: string) => void; val: [string, string][]; data?: string }) {
  const id = useId();
  return (
    <div className="m-falt min-w-0">
      <label htmlFor={id}>{etikett}</label>
      <select id={id} value={varde} onChange={(e) => onVal(e.target.value)} {...(data ? { [`data-${data}`]: true } : {})}>
        {val.map(([v, n]) => (
          <option key={v} value={v}>
            {n}
          </option>
        ))}
      </select>
    </div>
  );
}
