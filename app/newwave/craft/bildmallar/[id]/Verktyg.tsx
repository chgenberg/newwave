"use client";

import Link from "next/link";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { Punkter, Ruta, useStangRuta } from "@/components/newwave/mall/Ruta";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import type { Mall, Ratt } from "@/lib/bildmallar/mallar";
import type { Pt } from "@/lib/bildmallar/motor";
import { type MotivDel, UPPSTALLNINGAR } from "@/lib/bildmallar/motivdel";
import { type Form, franMotor, nyYta, type Redigerad, tillMotor } from "@/lib/bildmallar/redigera";
import { type Bildval, tarKorningensVal } from "@/lib/bildmallar/val";
import { godkannMall, type Svar, sparaYtor, starta, taBort } from "../actions";
import { Besked, RattFalt } from "../Delar";
import { MallSok, type Mallval } from "../MallSok";
import { KlubbSok, type Klubb } from "./KlubbSok";
import { Brytare, type Grafikval, Lista, MotivPanel, MotivRamar, Reglage } from "./Motiv";
import { forstaUtsnitt, NarbildRad, NarbildRam, type Utsnitt } from "./Narbild";

type Lage = "yta" | "motiv" | "mask" | "klipp";
const LAGE_NAMN: Record<Lage, string> = { yta: "Ytan", motiv: "Motiv", mask: "Mask", klipp: "Klippyta" };
const METOD_NAMN = { tryck: "Tryck", brodyr: "Brodyr", stick: "Stickat" } as const;
const FORM_NAMN: Record<Form, string> = { plan: "Plan", bojd: "Böjd", rund: "Rund" };

export function Verktyg({
  mall,
  oga,
  typer,
  wordmarks,
  typsnitt,
  grafik: grafiken,
  andraMallar,
  plagg,
  medProdukter,
  klubb: forstaKlubb,
  kanGodkanna,
  utgangen,
}: {
  mall: Mall;
  oga: React.ReactNode;
  typer: { id: string; namn: string }[];
  wordmarks: Bildval[];
  typsnitt: Bildval[];
  grafik: Grafikval[];
  andraMallar: Mallval[];
  /** Plaggets färg vid varje yta. */
  plagg: Record<string, string>;
  medProdukter: number;
  klubb: Klubb | null;
  kanGodkanna: boolean;
  utgangen: boolean;
}) {
  const [W, H] = [mall.bredd, mall.hojd];
  // I en närbild går ytan långt utanför fotot.
  const [minst, mest] = mall.typ === "detalj" ? [-6, 7] : [-0.2, 1.2];
  const kl = (v: number) => Math.max(minst, Math.min(mest, v));
  const start = useMemo(() => ({ namn: mall.namn, typ: mall.typ as string, ratt: mall.ratt ?? {}, ytor: mall.ytor.map((y) => franMotor(y, W, H)) }), [mall, W, H]);
  const [namn, setNamn] = useState(start.namn);
  const [typ, setTyp] = useState(start.typ);
  const [ytor, setYtor] = useState<Redigerad[]>(start.ytor);
  const [ratt, setRatt] = useState<Ratt>(start.ratt);
  const [grafik, setGrafik] = useState(grafiken);
  const [del, setDel] = useState<string | null>(null);
  const [utsnitt, setUtsnitt] = useState<Utsnitt | null>(null);
  const [sparat, setSparat] = useState(() => JSON.stringify({ namn: start.namn, typ: start.typ, ratt: start.ratt, ytor: start.ytor.map((y) => tillMotor(y, W, H)) }));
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
  const nu = JSON.stringify({ namn: namn.trim(), typ, ratt, ytor: motorYtor });
  const andrat = nu !== sparat;
  const y = ytor[Math.min(vald, ytor.length - 1)];
  const andra = (f: (y: Redigerad) => Redigerad) => setYtor((alla) => alla.map((x, i) => (i === vald ? f(x) : x)));

  useEffect(() => () => (prov ? URL.revokeObjectURL(prov.url) : undefined), [prov]);

  // I läget Motiv ritas bilden om så fort något ändras, liten och snabb.
  const [levande, setLevande] = useState<{ url: string; undantag: string[]; del: Utsnitt | null } | null>(null);
  const [levandeFel, setLevandeFel] = useState<string | null>(null);
  const [ritarLevande, setRitarLevande] = useState(false);
  // En liten yta visas närmare, så att det går att se och dra i delarna. Ramen har fotots egen proportion.
  const [narmare, setNarmare] = useState(true);
  const motivLage = lage === "motiv" && visa === "mall";
  const nara = useMemo(() => naraYtan(y), [y]);
  const narDel = motivLage && narmare ? nara : null;
  const attRita = motivLage && klubb && !utgangen ? JSON.stringify({ ytor: motorYtor, clubId: klubb.id, design: wordmark, liten: true, ...(narDel ? { del: narDel } : {}) }) : null;
  useEffect(() => () => (levande ? URL.revokeObjectURL(levande.url) : undefined), [levande]);
  useEffect(() => {
    if (!attRita) return;
    const stopp = new AbortController();
    const t = setTimeout(async () => {
      setRitarLevande(true);
      const r = await rita(mall.id, attRita, stopp.signal);
      if (stopp.signal.aborted) return;
      setRitarLevande(false);
      setLevandeFel("fel" in r ? r.fel : null);
      if (!("fel" in r)) setLevande({ url: URL.createObjectURL(r.bild), undantag: r.undantag, del: (JSON.parse(attRita) as { del?: Utsnitt }).del ?? null });
    }, 180);
    return () => {
      clearTimeout(t);
      stopp.abort();
    };
  }, [attRita, mall.id]);

  async function spara() {
    setSparar(true);
    const r = await sparaYtor(mall.id, { namn: namn.trim(), typ, ratt, ytor: motorYtor }).catch(() => ({ fel: "Kunde inte spara." }) as Svar);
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
    const r = await rita(mall.id, JSON.stringify({ ytor: motorYtor, clubId: klubb.id, design: wordmark }));
    setRitarProv(false);
    if ("fel" in r) return setProvFel(r.fel);
    setProv({ url: URL.createObjectURL(r.bild), undantag: r.undantag });
    setUtsnitt(null);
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
    if (lage !== "yta" || visa !== "mall" || utsnitt) return;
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
    if ((lage !== "mask" && lage !== "klipp") || visa !== "mall") return;
    setRitar((r) => [...r, punkt(e)]);
  }
  function klarRitat() {
    if (ritar.length < 3) return;
    andra((x) => (lage === "mask" ? { ...x, mask: [...x.mask, ritar] } : { ...x, klipp: ritar }));
    setRitar([]);
    setLage("yta");
  }
  /** Ytans motiv: wordmarket eller märket som förut, eller egna delar. */
  function byt(motiv: "wordmark" | "marke" | "eget") {
    setDel(null);
    if (motiv !== "eget") return andra(({ delar: _delar, ...x }) => ({ ...x, motiv, ...(motiv === "marke" && x.motiv !== "marke" ? { fritt: true } : {}) }));
    andra((x) => ({ ...x, delar: x.delar ?? UPPSTALLNINGAR["wordmark-text"].delar.map((d) => ({ ...d })) }));
    setVisa("mall");
    setLage("motiv");
  }
  const sattDelar = (delar: MotivDel[]) => andra((x) => ({ ...x, delar }));
  const motivet = (x: Redigerad) => JSON.stringify([x.motiv, x.delar ?? null]);
  const narbild = lage === "yta" && visa === "mall" ? utsnitt : null;
  const visad = visa === "prov" && prov ? prov.url : `/api/v1/bildmallar/${mall.id}/foto?w=1600&v=${Date.parse(mall.updatedAt)}`;
  const undantag = visa === "prov" ? prov?.undantag : attRita ? levande?.undantag : undefined;

  const poly = (p: Pt[]) => p.map((q) => `${q[0]},${q[1]}`).join(" ");

  return (
    <div className="m-sida">
      <Sidhuvud
        oga={oga}
        titel={namn || "Mall"}
      >
        <span className={`m-marke ${status === "godkand" ? "m-gron" : "m-gra"}`}>{status === "godkand" ? "Godkänd" : "Utkast"}</span>
        {utgangen ? <span className="m-marke m-rod">Rätten har gått ut</span> : null}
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
            {mall.grupp || mall.kalla?.startsWith("nwg:") ? null : <RattFalt ratt={ratt} onVal={setRatt} />}
            {mall.grupp ? null : (
              <KopieraYtor
                mallar={andraMallar}
                onYtor={(nya) => {
                  setYtor(nya.map((x) => franMotor(x, W, H)));
                  setVald(0);
                  setDel(null);
                  setVisa("mall");
                  setLage("yta");
                }}
              />
            )}
            {mall.grupp || mall.typ === "detalj" ? null : (
              <NarbildKnapp
                forLitet={Math.min(W, H) < 1000}
                onVal={() => {
                  setVisa("mall");
                  setLage("yta");
                  setUtsnitt(forstaUtsnitt([y.horn.reduce((a, p) => a + p[0], 0) / 4, y.horn.reduce((a, p) => a + p[1], 0) / 4], W, H));
                }}
              />
            )}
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
        {mall.grupp ? (
          <Link href={`/newwave/craft/bildmallar/grupp?id=${mall.id}`} className="m-knapp-tyst">
            Uppställningen
          </Link>
        ) : null}
        <Kor mallId={mall.id} wordmarks={tarKorningensVal(ytor) ? wordmarks : null} wordmark={wordmark} medProdukter={medProdukter} andrat={andrat} utgangen={utgangen} />
      </Sidhuvud>

      <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="m-kort grid gap-3 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1">
            <nav className="m-filter" aria-label="Rita">
              {(Object.keys(LAGE_NAMN) as Lage[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={lage === l && visa === "mall"}
                  onClick={() => {
                    setVisa("mall");
                    setLage(l);
                    setRitar([]);
                    setUtsnitt(null);
                  }}
                  data-lage={l}
                >
                  {LAGE_NAMN[l]}
                </button>
              ))}
            </nav>
            {motivLage && nara ? (
              <button type="button" className="m-knapp-tyst m-liten" onClick={() => setNarmare((n) => !n)} data-narmare>
                {narmare ? "Hela bilden" : "Närmare"}
              </button>
            ) : null}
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

          <div className={`m-bild ${ritarLevande && attRita ? "m-vanta" : ""}`} style={{ background: "var(--m-tint)" }}>
            <div className={`relative w-full select-none ${narDel ? "overflow-hidden" : ""}`} style={{ aspectRatio: `${W} / ${H}`, maxHeight: "72vh", maxWidth: `calc(72vh * ${W / H})` }}>
            <div
              ref={scen}
              className="absolute"
              style={{
                ...(narDel ? { left: `${(-narDel.x / narDel.w) * 100}%`, top: `${(-narDel.y / narDel.h) * 100}%`, width: `${100 / narDel.w}%`, height: `${100 / narDel.h}%` } : { inset: 0 }),
                touchAction: motivLage || visa === "prov" ? "pan-y" : "none",
                cursor: (lage === "mask" || lage === "klipp") && visa === "mall" ? "crosshair" : "default",
              }}
              onPointerMove={flytta}
              onPointerUp={upp}
              onPointerCancel={upp}
              onPointerDown={klick}
              data-scen
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={visad} alt={namn} draggable={false} className="absolute inset-0 h-full w-full object-contain" />
              {motivLage ? (
                <>
                  {levande && attRita ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={levande.url} alt="" draggable={false} className="absolute" style={levande.del ? { left: `${levande.del.x * 100}%`, top: `${levande.del.y * 100}%`, width: `${levande.del.w * 100}%`, height: `${levande.del.h * 100}%` } : { inset: 0, width: "100%", height: "100%" }} data-levande />
                  ) : null}
                  {/* De andra ytorna går att välja direkt i bilden. */}
                  <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
                    {ytor.map((x, i) => (i === vald ? null : <polygon key={x.id} points={poly(x.horn)} fill="transparent" stroke="var(--m-muted)" strokeWidth="1" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" opacity="0.6" style={{ cursor: "pointer", pointerEvents: "all" }} onPointerDown={() => { setVald(i); setDel(null); }} />))}
                  </svg>
                  {y.delar ? <MotivRamar yta={y} W={W} H={H} scen={scen} vald={del} onVal={setDel} onDelar={sattDelar} /> : null}
                </>
              ) : null}
              {narbild ? <NarbildRam r={narbild} scen={scen} onVal={setUtsnitt} /> : null}
              {visa === "mall" && lage !== "motiv" && !narbild ? (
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
          </div>

          {narbild ? <NarbildRad mall={mall} r={narbild} onAvbryt={() => setUtsnitt(null)} /> : null}
          {(lage === "mask" || lage === "klipp") && visa === "mall" ? (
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
          {attRita && levandeFel ? (
            <p role="alert" className="m-fel px-1 pb-1">
              {levandeFel}
            </p>
          ) : null}
          {undantag?.length ? (
            <ul className="flex flex-wrap gap-1.5 px-1 pb-1" data-undantag>
              {undantag.map((u) => (
                <li key={u} className="m-marke m-orange !h-auto min-h-6 whitespace-normal py-1">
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
                  <button
                    key={x.id}
                    type="button"
                    aria-pressed={i === vald}
                    onClick={() => {
                      setVald(i);
                      setDel(null);
                    }}
                  >
                    <span className="max-w-[210px] truncate leading-normal">{x.etikett || "Yta"}</span>
                  </button>
                ))}
              </nav>
              <button
                type="button"
                className="m-rund"
                aria-label="Lägg till en yta"
                disabled={ytor.length >= 24}
                onClick={() => {
                  setYtor((a) => [...a, nyYta(a, y)]);
                  setVald(ytor.length);
                  setDel(null);
                  setLage("yta");
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
            </div>

            {y.metod === "stick" ? (
              <Val etikett="Motiv" val={y.delar ? "eget" : "halsduk"} alt={{ halsduk: "Halsduken", eget: "Eget" }} onVal={(m) => byt(m === "eget" ? "eget" : y.motiv)} />
            ) : (
              <Val etikett="Motiv" val={y.delar ? "eget" : y.motiv} alt={{ wordmark: "Wordmark", marke: "Märket", eget: "Eget" }} onVal={byt} />
            )}
            {y.delar ? <MotivPanel key={y.id} yta={y} onDelar={sattDelar} vald={del} onVal={(id) => { setDel(id); setVisa("mall"); setLage("motiv"); }} val={wordmarks} typsnitt={typsnitt} grafik={grafik} onGrafik={(g) => setGrafik((a) => [g, ...a.filter((x) => x.id !== g.id)])} klubb={klubb} wordmark={wordmark} plagg={plagg[y.id] || y.plagg || y.egen?.farg || (y.mork ? "#1A1A1C" : "#F4F4F2")} /> : null}
            {ytor.some((x) => motivet(x) !== motivet(y)) ? (
              <button type="button" className="m-knapp-tyst m-liten justify-self-start" onClick={() => setYtor((alla) => alla.map(({ delar: _delar, ...x }) => ({ ...x, motiv: y.motiv, ...(y.delar ? { delar: y.delar } : {}) })))} data-samma>
                Samma på alla ytor
              </button>
            ) : null}
          </section>

          <section className="m-kort grid gap-4 p-5">
            <div className="m-falt">
              <label htmlFor="v-etikett">Etikett</label>
              <input id="v-etikett" value={y.etikett} maxLength={60} onChange={(e) => andra((x) => ({ ...x, etikett: e.target.value }))} />
            </div>
            <Val etikett="Metod" val={y.metod} alt={METOD_NAMN} onVal={(metod) => andra((x) => ({ ...x, metod, ...(metod === "stick" ? { mork: true } : {}) }))} />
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
                  setDel(null);
                }}
              >
                Ta bort ytan
              </button>
            ) : null}
          </section>

          <section className="m-kort grid gap-4 p-5">
            <h2 className="m-rubrik2">Förhandsbild</h2>
            <KlubbSok id="v-klubb" etikett="Klubb" vald={klubb} onVal={setKlubb} />
            {tarKorningensVal(ytor) ? <WordmarkVal id="v-wm" wordmarks={wordmarks} varde={wordmark} onVal={setWordmark} /> : null}
            <button type="button" className="m-knapp m-bred" disabled={!klubb || ritarProv || utgangen} onClick={provRita} data-prov>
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

/** Den del av fotot som visar ytan nära, med luft runt om. Null när ytan redan är stor i bilden. */
function naraYtan(y: Redigerad | undefined): Utsnitt | null {
  if (!y) return null;
  const inne = (v: number) => Math.max(0, Math.min(1, v));
  const [xs, ys] = [y.horn.map((p) => inne(p[0])), y.horn.map((p) => inne(p[1]))];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.max(0.12, Math.max(x1 - x0, y1 - y0) / 0.62);
  if (s > 0.72) return null;
  const r = (v: number) => Math.round(v * 10_000) / 10_000;
  const plats = (a: number, b: number) => r(Math.max(0, Math.min(1 - s, (a + b) / 2 - s / 2)));
  return { x: plats(x0, x1), y: plats(y0, y1), w: r(s), h: r(s) };
}

type Ritad = { bild: Blob; undantag: string[] } | { fel: string };
/** Bilden från servern, med det som saknas eller bör ses över. */
async function rita(mallId: string, body: string, signal?: AbortSignal): Promise<Ritad> {
  const r = await fetch(`/api/v1/bildmallar/${mallId}/prov`, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal }).catch(() => null);
  if (!r?.ok) return { fel: ((await r?.json().catch(() => null)) as { fel?: string } | null)?.fel ?? "Bilden gick inte att rita." };
  let undantag: string[] = [];
  try {
    undantag = JSON.parse(decodeURIComponent(r.headers.get("X-Undantag") ?? "%5B%5D")) as string[];
  } catch {}
  return { bild: await r.blob(), undantag };
}

/** Ytorna från en annan mall, för foton som liknar varandra. */
function KopieraYtor({ mallar, onYtor }: { mallar: Mallval[]; onYtor: (y: Mall["ytor"]) => void }) {
  const stang = useStangRuta();
  const [fel, setFel] = useState<string | null>(null);
  async function hamta(id: string) {
    const r = await fetch(`/api/v1/bildmallar/${id}/ytor`).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { ytor?: Mall["ytor"]; fel?: string } | null;
    if (!j?.ytor) return setFel(j?.fel ?? "Ytorna gick inte att hämta.");
    // Det som bara gäller det andra fotot följer inte med.
    onYtor(j.ytor.map(({ plagg: _plagg, egen: _egen, lager: _lager, ...y }) => y));
    stang();
  }
  if (!mallar.length) return null;
  return (
    <>
      <MallSok id="v-kopiera" etikett="Kopiera ytorna från" mallar={mallar} vald={null} onVal={(m) => m && hamta(m.id)} />
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
    </>
  );
}

function NarbildKnapp({ forLitet, onVal }: { forLitet: boolean; onVal: () => void }) {
  const stang = useStangRuta();
  return (
    <button
      type="button"
      className="m-knapp-tyst m-bred"
      disabled={forLitet}
      title={forLitet ? "Fotot är för litet för en närbild" : undefined}
      onClick={() => {
        onVal();
        stang();
      }}
      data-narbild
    >
      Gör en närbild
    </button>
  );
}

/** Wordmarket eller den sparade designen som läggs på ytorna. */
function WordmarkVal({ id, wordmarks, varde, onVal, namn }: { id: string; wordmarks: Bildval[]; varde: string; onVal?: (v: string) => void; namn?: string }) {
  const [eget, setEget] = useState(varde);
  const nu = onVal ? varde : eget;
  return (
    <>
      {namn ? <input type="hidden" name={namn} value={nu} /> : null}
      <Lista id={id} etikett={wordmarks.some((w) => w.id.startsWith("ds-")) ? "Wordmark eller design" : "Wordmark"} varde={nu} val={wordmarks} onVal={onVal ?? setEget} />
    </>
  );
}

/** Körningen: mallen, med ett wordmark när ytorna tar det, för klubbarna med produkter, alla i registret eller utvalda klubbar. */
function Kor({ mallId, wordmarks, wordmark, medProdukter, andrat, utgangen }: { mallId: string; wordmarks: Bildval[] | null; wordmark: string; medProdukter: number; andrat: boolean; utgangen: boolean }) {
  const [s, action, pending] = useActionState<Svar, FormData>(starta, null);
  const [urval, setUrval] = useState<"produkter" | "alla" | "valda">(medProdukter ? "produkter" : "valda");
  const [valda, setValda] = useState<Klubb[]>([]);
  return (
    <Ruta knapp={{ label: "Kör för klubbar", disabled: andrat || utgangen, title: utgangen ? "Rätten att använda fotot har gått ut" : andrat ? "Spara först" : undefined }} titel="Kör för klubbar" last={pending}>
      <form action={action} className="grid gap-4">
        <input type="hidden" name="mall" value={mallId} />
        {wordmarks ? <WordmarkVal id="k-wm" namn="wordmark" wordmarks={wordmarks} varde={wordmark} /> : null}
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
