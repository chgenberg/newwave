"use client";

import { useActionState, useEffect, useId, useMemo, useRef, useState } from "react";
import { Punkter, Ruta } from "@/components/newwave/mall/Ruta";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import type { Mall } from "@/lib/bildmallar/mallar";
import type { Pt } from "@/lib/bildmallar/motor";
import { type Form, franMotor, nyYta, type Redigerad, tillMotor } from "@/lib/bildmallar/redigera";
import { godkannMall, type Svar, sparaYtor, starta, taBort } from "../actions";
import { Besked } from "../Delar";
import { KlubbSok, type Klubb } from "./KlubbSok";

type Lage = "yta" | "mask" | "klipp";
const METOD_NAMN = { tryck: "Tryck", brodyr: "Brodyr", stick: "Stickat" } as const;
const FORM_NAMN: Record<Form, string> = { plan: "Plan", bojd: "Böjd", rund: "Rund" };
const kl = (v: number) => Math.max(-0.2, Math.min(1.2, v));

export function Verktyg({
  mall,
  oga,
  typer,
  wordmarks,
  medProdukter,
  klubb: forstaKlubb,
  kanGodkanna,
}: {
  mall: Mall;
  oga: React.ReactNode;
  typer: { id: string; namn: string }[];
  wordmarks: { id: string; namn: string; stil: string }[];
  medProdukter: number;
  klubb: Klubb | null;
  kanGodkanna: boolean;
}) {
  const [W, H] = [mall.bredd, mall.hojd];
  const start = useMemo(() => ({ namn: mall.namn, typ: mall.typ as string, ytor: mall.ytor.map((y) => franMotor(y, W, H)) }), [mall, W, H]);
  const [namn, setNamn] = useState(start.namn);
  const [typ, setTyp] = useState(start.typ);
  const [ytor, setYtor] = useState<Redigerad[]>(start.ytor);
  const [sparat, setSparat] = useState(() => JSON.stringify({ namn: start.namn, typ: start.typ, ytor: start.ytor.map((y) => tillMotor(y, W, H)) }));
  const [status, setStatus] = useState(mall.status);
  const [vald, setVald] = useState(0);
  const [lage, setLage] = useState<Lage>("yta");
  const [ritar, setRitar] = useState<Pt[]>([]);
  const [besked, setBesked] = useState<Svar>(null);
  const [sparar, setSparar] = useState(false);
  // Förhandsbilden.
  const [klubb, setKlubb] = useState<Klubb | null>(forstaKlubb);
  const [wordmark, setWordmark] = useState(wordmarks.some((w) => w.id === "kapsel") ? "kapsel" : (wordmarks[0]?.id ?? ""));
  const [prov, setProv] = useState<{ url: string; undantag: string[] } | null>(null);
  const [provFel, setProvFel] = useState<string | null>(null);
  const [ritarProv, setRitarProv] = useState(false);
  const [visa, setVisa] = useState<"mall" | "prov">("mall");

  const motorYtor = useMemo(() => ytor.map((y) => tillMotor(y, W, H)), [ytor, W, H]);
  const nu = JSON.stringify({ namn: namn.trim(), typ, ytor: motorYtor });
  const andrat = nu !== sparat;
  const y = ytor[Math.min(vald, ytor.length - 1)];
  const andra = (f: (y: Redigerad) => Redigerad) => setYtor((alla) => alla.map((x, i) => (i === vald ? f(x) : x)));

  useEffect(() => () => (prov ? URL.revokeObjectURL(prov.url) : undefined), [prov]);

  async function spara() {
    setSparar(true);
    const r = await sparaYtor(mall.id, { namn: namn.trim(), typ, ytor: motorYtor }).catch(() => ({ fel: "Kunde inte spara." }) as Svar);
    setSparar(false);
    setBesked(r);
    if (r && "ok" in r) {
      setSparat(nu);
      if ("status" in r && r.status) setStatus(r.status);
    }
  }
  async function godkann() {
    const r = await godkannMall(mall.id);
    setBesked(r);
    if (r && "ok" in r) setStatus("godkand");
  }
  async function provRita() {
    if (!klubb) return;
    setRitarProv(true);
    setProvFel(null);
    const r = await fetch(`/api/v1/bildmallar/${mall.id}/prov`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ytor: motorYtor, clubId: klubb.id, wordmark }) }).catch(() => null);
    setRitarProv(false);
    const undantag = (() => {
      try {
        return JSON.parse(decodeURIComponent(r?.headers.get("X-Undantag") ?? "%5B%5D")) as string[];
      } catch {
        return [];
      }
    })();
    if (!r?.ok) {
      const j = (await r?.json().catch(() => null)) as { fel?: string } | null;
      return setProvFel(j?.fel ?? "Bilden gick inte att rita.");
    }
    setProv({ url: URL.createObjectURL(await r.blob()), undantag });
    setVisa("prov");
  }

  // ── Ritytan ────────────────────────────────────────────────────────────────
  const scen = useRef<HTMLDivElement>(null);
  const drag = useRef<{ horn: number | "allt"; fran: Pt; start: [Pt, Pt, Pt, Pt] } | null>(null);
  const punkt = (e: React.PointerEvent): Pt => {
    const r = scen.current!.getBoundingClientRect();
    return [kl((e.clientX - r.left) / r.width), kl((e.clientY - r.top) / r.height)];
  };
  function ner(e: React.PointerEvent, horn: number | "allt") {
    if (lage !== "yta" || visa !== "mall") return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { horn, fran: punkt(e), start: y.horn };
  }
  function flytta(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = punkt(e);
    const [dx, dy] = [p[0] - d.fran[0], p[1] - d.fran[1]];
    andra((x) => ({ ...x, horn: d.start.map((h, i) => (d.horn === "allt" || d.horn === i ? [kl(h[0] + dx), kl(h[1] + dy)] : h)) as [Pt, Pt, Pt, Pt] }));
  }
  const upp = () => (drag.current = null);
  function klick(e: React.PointerEvent) {
    if (lage === "yta" || visa !== "mall") return;
    setRitar((r) => [...r, punkt(e)]);
  }
  function klarRitat() {
    if (ritar.length < 3) return;
    andra((x) => (lage === "mask" ? { ...x, mask: [...x.mask, ritar] } : { ...x, klipp: ritar }));
    setRitar([]);
    setLage("yta");
  }
  const poly = (p: Pt[]) => p.map((q) => `${q[0]},${q[1]}`).join(" ");

  return (
    <div className="m-sida">
      <Sidhuvud
        oga={oga}
        titel={namn || "Mall"}
      >
        <span className={`m-marke ${status === "godkand" ? "m-gron" : "m-gra"}`}>{status === "godkand" ? "Godkänd" : "Utkast"}</span>
        <Ruta knapp={{ label: <Punkter />, className: "m-rund", aria: "Mallen" }} titel="Mallen">
          <div className="grid gap-4">
            <div className="m-falt">
              <label htmlFor="v-namn">Namn</label>
              <input id="v-namn" value={namn} maxLength={80} onChange={(e) => setNamn(e.target.value)} />
            </div>
            <div className="m-falt">
              <label htmlFor="v-typ">Typ</label>
              <select id="v-typ" value={typ} onChange={(e) => setTyp(e.target.value)}>
                {typer.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.namn}
                  </option>
                ))}
              </select>
            </div>
            <form action={taBort.bind(null, mall.id)} onSubmit={(e) => !confirm("Ta bort mallen och dess körningar? Det går inte att ångra.") && e.preventDefault()}>
              <button type="submit" className="m-knapp-tyst m-fara m-bred">
                Ta bort mallen
              </button>
            </form>
          </div>
        </Ruta>
        {kanGodkanna && status !== "godkand" ? (
          <button type="button" className="m-knapp-tyst" disabled={andrat} title={andrat ? "Spara först" : undefined} onClick={godkann}>
            Godkänn
          </button>
        ) : null}
        <button type="button" className="m-knapp-tyst" disabled={!andrat || sparar} onClick={spara} data-spara>
          {sparar ? "Sparar…" : andrat ? "Spara" : "Sparat"}
        </button>
        <Kor mallId={mall.id} wordmarks={wordmarks} wordmark={wordmark} medProdukter={medProdukter} andrat={andrat} />
      </Sidhuvud>

      <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="m-kort grid gap-3 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1">
            <nav className="m-filter" aria-label="Rita">
              {(["yta", "mask", "klipp"] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={lage === l && visa === "mall"}
                  onClick={() => {
                    setVisa("mall");
                    setLage(l);
                    setRitar([]);
                  }}
                >
                  {l === "yta" ? "Ytan" : l === "mask" ? "Mask" : "Klippyta"}
                </button>
              ))}
            </nav>
            {prov ? (
              <nav className="m-filter" aria-label="Visa">
                <button type="button" aria-pressed={visa === "mall"} onClick={() => setVisa("mall")}>
                  Mall
                </button>
                <button type="button" aria-pressed={visa === "prov"} onClick={() => setVisa("prov")}>
                  Förhandsbild
                </button>
              </nav>
            ) : null}
          </div>

          <div className="m-bild" style={{ background: "var(--m-tint)" }}>
            <div
              ref={scen}
              className="relative w-full select-none"
              style={{ aspectRatio: `${W} / ${H}`, maxHeight: "72vh", maxWidth: `calc(72vh * ${W / H})`, touchAction: "none", cursor: lage === "yta" || visa === "prov" ? "default" : "crosshair" }}
              onPointerMove={flytta}
              onPointerUp={upp}
              onPointerCancel={upp}
              onPointerDown={klick}
              data-scen
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={visa === "prov" && prov ? prov.url : `/api/v1/bildmallar/${mall.id}/foto?w=1600&v=${Date.parse(mall.updatedAt)}`} alt={namn} draggable={false} className="absolute inset-0 h-full w-full object-contain" />
              {visa === "mall" ? (
                <>
                  <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
                    {ytor.map((x, i) => (
                      <g key={x.id}>
                        {x.klipp ? <polygon points={poly(x.klipp)} fill="none" stroke="var(--m-bla)" strokeWidth="1.5" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" opacity={i === vald ? 1 : 0.4} /> : null}
                        {x.mask.map((m, k) => (
                          <polygon key={k} points={poly(m)} fill="var(--m-rosa)" fillOpacity={i === vald ? 0.35 : 0.15} stroke="var(--m-rosa)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                        ))}
                        <polygon
                          points={poly(x.horn)}
                          fill={i === vald ? "rgba(255,255,255,.18)" : "none"}
                          stroke={i === vald ? "var(--m-ink)" : "var(--m-muted)"}
                          strokeWidth={i === vald ? 2 : 1.25}
                          strokeDasharray={i === vald ? undefined : "4 4"}
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    ))}
                    {ritar.length ? <polyline points={poly(ritar)} fill="none" stroke={lage === "mask" ? "var(--m-rosa)" : "var(--m-bla)"} strokeWidth="2" vectorEffect="non-scaling-stroke" /> : null}
                  </svg>
                  {lage === "yta" ? (
                    <>
                      <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
                        <polygon points={poly(y.horn)} fill="transparent" style={{ cursor: "move", pointerEvents: "all" }} onPointerDown={(e) => ner(e, "allt")} data-flytta />
                      </svg>
                      {y.horn.map((h, i) => (
                        <button
                          key={i}
                          type="button"
                          aria-label={["Övre vänstra hörnet", "Övre högra hörnet", "Nedre högra hörnet", "Nedre vänstra hörnet"][i]}
                          className="absolute h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-[var(--m-ink)] bg-[var(--m-surface)] shadow-[0_2px_8px_var(--m-djup)] active:cursor-grabbing"
                          style={{ left: `${h[0] * 100}%`, top: `${h[1] * 100}%`, touchAction: "none" }}
                          onPointerDown={(e) => ner(e, i)}
                          onKeyDown={(e) => {
                            const steg = e.shiftKey ? 0.01 : 0.002;
                            const d = { ArrowLeft: [-steg, 0], ArrowRight: [steg, 0], ArrowUp: [0, -steg], ArrowDown: [0, steg] }[e.key];
                            if (!d) return;
                            e.preventDefault();
                            andra((x) => ({ ...x, horn: x.horn.map((p, k) => (k === i ? [kl(p[0] + d[0]), kl(p[1] + d[1])] : p)) as [Pt, Pt, Pt, Pt] }));
                          }}
                          data-horn={i}
                        />
                      ))}
                    </>
                  ) : null}
                  {ritar.map((p, i) => (
                    <span key={i} className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--m-ink)]" style={{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%` }} />
                  ))}
                </>
              ) : null}
            </div>
          </div>

          {lage !== "yta" && visa === "mall" ? (
            <div className="flex flex-wrap items-center gap-2 px-1 pb-1">
              <span className="m-etikett">{ritar.length} punkter</span>
              <button type="button" className="m-knapp m-liten" disabled={ritar.length < 3} onClick={klarRitat}>
                Klar
              </button>
              <button type="button" className="m-knapp-tyst m-liten" disabled={!ritar.length} onClick={() => setRitar((r) => r.slice(0, -1))}>
                Ångra punkt
              </button>
              <button
                type="button"
                className="m-knapp-tyst m-liten"
                onClick={() => {
                  setRitar([]);
                  setLage("yta");
                }}
              >
                Avbryt
              </button>
            </div>
          ) : null}
          {visa === "prov" && prov?.undantag.length ? (
            <ul className="flex flex-wrap gap-1.5 px-1 pb-1">
              {prov.undantag.map((u) => (
                <li key={u} className="m-marke m-orange">
                  {u}
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <aside className="grid gap-[14px]">
          <section className="m-kort grid gap-4 p-5">
            <div className="flex flex-wrap items-center gap-1.5">
              <nav className="m-val contents" aria-label="Ytor">
                {ytor.map((x, i) => (
                  <button key={x.id} type="button" aria-pressed={i === vald} onClick={() => setVald(i)}>
                    {x.etikett || "Yta"}
                  </button>
                ))}
              </nav>
              <button
                type="button"
                className="m-rund"
                aria-label="Lägg till en yta"
                disabled={ytor.length >= 12}
                onClick={() => {
                  setYtor((a) => [...a, nyYta(a)]);
                  setVald(ytor.length);
                  setLage("yta");
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
            </div>

            <div className="m-falt">
              <label htmlFor="v-etikett">Etikett</label>
              <input id="v-etikett" value={y.etikett} maxLength={60} onChange={(e) => andra((x) => ({ ...x, etikett: e.target.value }))} />
            </div>

            <Val etikett="Metod" val={y.metod} alt={METOD_NAMN} onVal={(metod) => andra((x) => ({ ...x, metod, ...(metod === "stick" ? { mork: true } : {}) }))} />
            {y.metod !== "stick" ? <Val etikett="Motiv" val={y.motiv} alt={{ wordmark: "Wordmark", marke: "Märket" }} onVal={(motiv) => andra((x) => ({ ...x, motiv }))} /> : null}
            <Val etikett="Form" val={y.form} alt={FORM_NAMN} onVal={(form) => andra((x) => ({ ...x, form }))} />

            {y.form === "plan" ? <Reglage etikett="Storlek" min={0.3} max={1.2} steg={0.01} varde={y.fill} visa={`${Math.round(y.fill * 100)} %`} onVal={(fill) => andra((x) => ({ ...x, fill }))} /> : null}
            {y.form === "bojd" ? <Reglage etikett="Böjning" min={0} max={180} steg={1} varde={y.bend} visa={`${y.bend}°`} onVal={(bend) => andra((x) => ({ ...x, bend }))} /> : null}
            {y.form === "rund" ? (
              <>
                <Reglage etikett="Radie" min={1} max={3} steg={0.05} varde={y.radie} visa={`${y.radie.toFixed(2)}×`} onVal={(radie) => andra((x) => ({ ...x, radie }))} />
                <Reglage etikett="Vinkel" min={-30} max={30} steg={1} varde={y.vinkel} visa={`${y.vinkel}°`} onVal={(vinkel) => andra((x) => ({ ...x, vinkel }))} />
              </>
            ) : null}

            <Brytare etikett="Mörk produkt" pa={y.mork} disabled={y.metod === "stick"} onVal={(mork) => andra((x) => ({ ...x, mork }))} />
            <Brytare etikett="Följer vecken" pa={y.mjuk} disabled={y.metod === "brodyr"} onVal={(mjuk) => andra((x) => ({ ...x, mjuk }))} />

            {y.mask.length || y.klipp ? (
              <ul className="flex flex-wrap gap-1.5">
                {y.mask.map((_, k) => (
                  <li key={k}>
                    <button type="button" className="m-marke m-rosa cursor-pointer border-0" aria-label={`Ta bort mask ${k + 1}`} onClick={() => andra((x) => ({ ...x, mask: x.mask.filter((__, j) => j !== k) }))}>
                      Mask {k + 1} ×
                    </button>
                  </li>
                ))}
                {y.klipp ? (
                  <li>
                    <button type="button" className="m-marke m-bla cursor-pointer border-0" aria-label="Ta bort klippytan" onClick={() => andra((x) => ({ ...x, klipp: null }))}>
                      Klippyta ×
                    </button>
                  </li>
                ) : null}
              </ul>
            ) : null}

            {ytor.length > 1 ? (
              <button
                type="button"
                className="m-knapp-tyst m-liten m-fara justify-self-start"
                onClick={() => {
                  setYtor((a) => a.filter((_, i) => i !== vald));
                  setVald(0);
                }}
              >
                Ta bort ytan
              </button>
            ) : null}
          </section>

          <section className="m-kort grid gap-4 p-5">
            <h2 className="m-rubrik2">Förhandsbild</h2>
            <KlubbSok id="v-klubb" etikett="Klubb" vald={klubb} onVal={setKlubb} />
            {ytor.some((x) => x.motiv === "wordmark" && x.metod !== "stick") ? <WordmarkVal id="v-wm" wordmarks={wordmarks} varde={wordmark} onVal={setWordmark} /> : null}
            <button type="button" className="m-knapp m-bred" disabled={!klubb || ritarProv} onClick={provRita} data-prov>
              {ritarProv ? "Ritar…" : "Förhandsgranska"}
            </button>
            {provFel ? (
              <p role="alert" className="m-fel">
                {provFel}
              </p>
            ) : null}
          </section>
        </aside>
      </div>

      {besked ? (
        <div role={"fel" in besked ? "alert" : "status"} className="m-besked">
          {"fel" in besked ? besked.fel : besked.ok}
          <button type="button" onClick={() => setBesked(null)}>
            OK
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Val<T extends string>({ etikett, val, alt, onVal }: { etikett: string; val: T; alt: Record<T, string>; onVal: (v: T) => void }) {
  return (
    <div className="m-falt">
      <span className="m-falt-namn">{etikett}</span>
      <div className="m-filter" role="group" aria-label={etikett}>
        {(Object.keys(alt) as T[]).map((k) => (
          <button key={k} type="button" aria-pressed={val === k} onClick={() => onVal(k)}>
            {alt[k]}
          </button>
        ))}
      </div>
    </div>
  );
}

function Reglage({ etikett, min, max, steg, varde, visa, onVal }: { etikett: string; min: number; max: number; steg: number; varde: number; visa: string; onVal: (v: number) => void }) {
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

function Brytare({ etikett, pa, disabled, onVal }: { etikett: string; pa: boolean; disabled?: boolean; onVal: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[14px]">{etikett}</span>
      <button type="button" role="switch" aria-checked={pa} aria-label={etikett} className="m-brytare" disabled={disabled} onClick={() => onVal(!pa)} />
    </div>
  );
}

export function WordmarkVal({ id, wordmarks, varde, onVal, namn }: { id: string; wordmarks: { id: string; namn: string; stil: string }[]; varde: string; onVal?: (v: string) => void; namn?: string }) {
  const stilar = [...new Set(wordmarks.map((w) => w.stil))];
  return (
    <div className="m-falt">
      <label htmlFor={id}>Wordmark</label>
      <select id={id} name={namn} value={onVal ? varde : undefined} defaultValue={onVal ? undefined : varde} onChange={onVal ? (e) => onVal(e.target.value) : undefined}>
        {stilar.map((s) => (
          <optgroup key={s} label={s}>
            {wordmarks
              .filter((w) => w.stil === s)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.namn}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

/** Körningen: mallen med ett wordmark för klubbarna med produkter, alla i registret eller utvalda klubbar. */
function Kor({ mallId, wordmarks, wordmark, medProdukter, andrat }: { mallId: string; wordmarks: { id: string; namn: string; stil: string }[]; wordmark: string; medProdukter: number; andrat: boolean }) {
  const [s, action, pending] = useActionState<Svar, FormData>(starta, null);
  const [urval, setUrval] = useState<"produkter" | "alla" | "valda">(medProdukter ? "produkter" : "valda");
  const [valda, setValda] = useState<Klubb[]>([]);
  return (
    <Ruta knapp={{ label: "Kör för klubbar", disabled: andrat, title: andrat ? "Spara först" : undefined }} titel="Kör för klubbar" last={pending}>
      <form action={action} className="grid gap-4">
        <input type="hidden" name="mall" value={mallId} />
        <WordmarkVal id="k-wm" namn="wordmark" wordmarks={wordmarks} varde={wordmark} />
        <div className="m-falt">
          <span className="m-falt-namn">Klubbar</span>
          <div className="m-filter" role="group" aria-label="Klubbar">
            {medProdukter ? (
              <button type="button" aria-pressed={urval === "produkter"} onClick={() => setUrval("produkter")}>
                Med produkter <small>{medProdukter}</small>
              </button>
            ) : null}
            <button type="button" aria-pressed={urval === "alla"} onClick={() => setUrval("alla")}>
              Alla
            </button>
            <button type="button" aria-pressed={urval === "valda"} onClick={() => setUrval("valda")}>
              Utvalda
            </button>
          </div>
          <input type="hidden" name="urval" value={urval} />
        </div>
        {urval === "valda" ? (
          <>
            <KlubbSok id="k-klubb" etikett="Lägg till klubb" vald={null} onVal={(k) => k && setValda((v) => (v.some((x) => x.id === k.id) ? v : [...v, k]))} />
            {valda.length ? (
              <ul className="flex flex-wrap gap-1.5">
                {valda.map((k) => (
                  <li key={k.id}>
                    <input type="hidden" name="klubb" value={k.id} />
                    <button type="button" className="m-marke cursor-pointer border-0" aria-label={`Ta bort ${k.namn}`} onClick={() => setValda((v) => v.filter((x) => x.id !== k.id))}>
                      {k.namn} ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
        <button type="submit" className="m-knapp m-bred" disabled={pending || (urval === "valda" && !valda.length)}>
          {pending ? "Startar…" : "Starta"}
        </button>
        <Besked s={s} />
      </form>
    </Ruta>
  );
}
