"use client";

/* eslint-disable @next/next/no-img-element -- de frilagda produkterna hämtas med inloggningen */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { BAKGRUNDER, GRUPPFORMAT, type Gruppformat, MAX_I_GRUPP, SKUGGOR, type Skugga, stallUpp, UPPSTALLNINGSFORMER, type Uppstallningen, type Uppstallningsform } from "@/lib/bildmallar/uppstallning";
import { mallTraffar, type Mallval } from "@/lib/bildmallar/val";
import { Reglage } from "../[id]/Motiv";

/** Höjden när den inte finns i underlaget: administratören ställer in den, så att storlekarna stämmer mot varandra. */
const OKAND_CM = 60;
type Produkt = { nyckel: string; mall: string; namn: string; cm: number; kvot: number; url: string; okand: boolean };
type Plats = { nyckel: string; x: number; y: number };
const VISAS = 12;

/** Den frilagda produkten och dess mått, hämtad en gång per mall och sida. */
const hamtade = new Map<string, Promise<{ url: string; cm: number | null; kvot: number }>>();
function frilagd(id: string) {
  let hit = hamtade.get(id);
  if (!hit) {
    hit = fetch(`/api/v1/bildmallar/${id}/frilagd`).then(async (r) => {
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { fel?: string } | null)?.fel ?? "Produkten gick inte att frilägga.");
      const { cm, kvot } = JSON.parse(r.headers.get("X-Matt") ?? "{}") as { cm: number | null; kvot: number };
      return { url: URL.createObjectURL(await r.blob()), cm, kvot };
    });
    hamtade.set(id, hit);
    hit.catch(() => hamtade.delete(id));
  }
  return hit;
}

export function Grupp({ oga, produkter: valbara, grupp }: { oga: React.ReactNode; produkter: Mallval[]; grupp: { id: string; namn: string; upp: Uppstallningen } | null }) {
  const router = useRouter();
  const [produkter, setProdukter] = useState<Produkt[]>([]);
  /** Bakerst först. */
  const [platser, setPlatser] = useState<Plats[]>([]);
  const [breddCm, setBreddCm] = useState(grupp?.upp.breddCm ?? 100);
  /** Null när produkterna är flyttade för hand: då behåller de sina platser när något annat ändras. */
  const [form, setForm] = useState<Uppstallningsform | null>(grupp ? null : "rad");
  const [o, setO] = useState<{ format: Gruppformat; bakgrund: string; skugga: Skugga }>(() => (grupp ? { format: grupp.upp.format, bakgrund: grupp.upp.bakgrund, skugga: grupp.upp.skugga } : { format: "liggande", bakgrund: "#EFEFEC", skugga: "vagg" }));
  const [vald, setVald] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [namn, setNamn] = useState(grupp?.namn ?? "");
  const [laddar, setLaddar] = useState(0);
  const [arbetar, setArbetar] = useState<"prov" | "spara" | null>(null);
  const [prov, setProv] = useState<string | null>(null);
  const [fel, setFel] = useState<string | null>(null);
  const nasta = useRef(0);
  /** Produkterna just nu: flera kan läggas till innan den första är hämtad. */
  const nu = useRef<Produkt[]>([]);
  useEffect(() => () => (prov ? URL.revokeObjectURL(prov) : undefined), [prov]);

  /** Ställer upp produkterna på nytt, från vänster till höger i listans ordning. */
  function stall(p: Produkt[], f = form, val = o) {
    nu.current = p;
    setProdukter(p);
    setProv(null);
    if (!p.length) return setPlatser([]);
    if (!f) return setPlatser((alla) => [...alla.filter((x) => p.some((y) => y.nyckel === x.nyckel)), ...p.filter((y) => !alla.some((x) => x.nyckel === y.nyckel)).map((y) => ({ nyckel: y.nyckel, x: 0.5, y: Math.max(...alla.map((x) => x.y), 0.5) }))]);
    const u = stallUpp(p.map((x) => ({ mall: x.nyckel, cm: x.cm, kvot: x.kvot })), f, val);
    setBreddCm(u.breddCm);
    setPlatser(u.delar.map((d) => ({ nyckel: d.mall, x: d.x, y: d.y })));
  }

  // En grupp som ändras öppnas som den står.
  useEffect(() => {
    if (!grupp) return;
    let med = true;
    Promise.all(grupp.upp.delar.map(async (d) => ({ d, f: await frilagd(d.mall) })))
      .then((r) => {
        if (!med) return;
        const p = r.map(({ d, f }, i): Produkt => ({ nyckel: `p${i}`, mall: d.mall, namn: valbara.find((v) => v.id === d.mall)?.namn ?? "Produkt", cm: d.cm, kvot: f.kvot, url: f.url, okand: f.cm === null }));
        nasta.current = p.length;
        nu.current = [...p].sort((a, b) => r[p.indexOf(a)].d.x - r[p.indexOf(b)].d.x);
        setProdukter(nu.current);
        const star = r.map(({ d }, i) => ({ nyckel: `p${i}`, x: d.x, y: d.y }));
        setPlatser(star);
        const lika = (f: Uppstallningsform) => stallUpp(nu.current.map((x) => ({ mall: x.nyckel, cm: x.cm, kvot: x.kvot })), f, grupp.upp).delar.every((d) => star.some((s) => s.nyckel === d.mall && Math.abs(s.x - d.x) + Math.abs(s.y - d.y) < 0.01));
        setForm((Object.keys(UPPSTALLNINGSFORMER) as Uppstallningsform[]).find(lika) ?? null);
      })
      .catch((e: Error) => med && setFel(e.message));
    return () => {
      med = false;
    };
  }, [grupp, valbara]);

  async function lagg(m: Mallval) {
    setFel(null);
    setLaddar((n) => n + 1);
    try {
      const f = await frilagd(m.id);
      const ny: Produkt = { nyckel: `p${nasta.current++}`, mall: m.id, namn: m.namn, cm: f.cm ?? OKAND_CM, kvot: f.kvot, url: f.url, okand: f.cm === null };
      stall([...nu.current, ny]);
      setVald(ny.nyckel);
    } catch (e) {
      setFel(`${m.namn}: ${e instanceof Error ? e.message : "gick inte att lägga till."}`);
    } finally {
      setLaddar((n) => n - 1);
    }
  }
  const byt = (val: Partial<typeof o>) => {
    const nytt = { ...o, ...val };
    setO(nytt);
    // Bakgrunden flyttar ingenting.
    if (val.format || val.skugga) stall(produkter, form, nytt);
    else setProv(null);
  };
  const per = new Map(produkter.map((p) => [p.nyckel, p]));
  const v = vald ? per.get(vald) : undefined;
  const plats = produkter.findIndex((p) => p.nyckel === vald);
  const flyttaIRaden = (steg: number) => {
    const ny = [...produkter];
    ny.splice(plats + steg, 0, ...ny.splice(plats, 1));
    stall(ny, form ?? "rad");
  };
  const djup = platser.findIndex((p) => p.nyckel === vald);
  const flyttaIDjupet = (steg: number) => {
    const ny = [...platser];
    ny.splice(djup + steg, 0, ...ny.splice(djup, 1));
    setPlatser(ny);
    setProv(null);
  };

  // ── Bilden ─────────────────────────────────────────────────────────────────
  const scen = useRef<HTMLDivElement>(null);
  const drag = useRef<{ nyckel: string; fran: [number, number]; start: Plats } | null>(null);
  const { bredd, hojd } = GRUPPFORMAT[o.format];
  const punkt = (e: React.PointerEvent): [number, number] => {
    const r = scen.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  function flytta(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = punkt(e);
    if (Math.abs(p[0] - d.fran[0]) + Math.abs(p[1] - d.fran[1]) > 0.004) setForm(null);
    const inne = (n: number) => Math.round(Math.max(0, Math.min(1.2, n)) * 10_000) / 10_000;
    setPlatser((alla) => alla.map((x) => (x.nyckel === d.nyckel ? { ...x, x: inne(d.start.x + p[0] - d.fran[0]), y: inne(d.start.y + p[1] - d.fran[1]) } : x)));
  }

  // Plaggets namn, eller "Grupp" när produkterna är olika.
  const plagg = [...new Set(produkter.map((p) => p.namn.split(" · ")[0]))];
  const forslag = plagg.length === 1 ? `${plagg[0]} · grupp`.slice(0, 80) : "Grupp";
  async function skicka(slag: "prov" | "spara") {
    setArbetar(slag);
    setFel(null);
    const upp: Uppstallningen = { ...o, breddCm, delar: platser.map((p) => ({ mall: per.get(p.nyckel)!.mall, x: p.x, y: p.y, cm: per.get(p.nyckel)!.cm })) };
    const r = await fetch("/api/v1/bildmallar/grupp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(slag === "prov" ? { upp, prov: true } : { upp, namn: namn.trim() || forslag, ...(grupp ? { id: grupp.id } : {}) }) }).catch(() => null);
    if (r?.ok && slag === "prov") setProv(URL.createObjectURL(await r.blob()));
    else {
      const j = (await r?.json().catch(() => null)) as { id?: string; fel?: string } | null;
      if (j?.id) return router.push(`/newwave/craft/bildmallar/${j.id}`);
      setFel(j?.fel ?? "Gruppen gick inte att bygga.");
    }
    setArbetar(null);
  }
  const traffar = mallTraffar(valbara, q);

  return (
    <div className="m-sida">
      <Sidhuvud oga={oga} titel={grupp ? "Uppställningen" : "Ny grupp"}>
        <button type="button" className="m-knapp-tyst" disabled={!produkter.length || Boolean(arbetar)} onClick={() => (prov ? setProv(null) : skicka("prov"))} data-gruppprov>
          {arbetar === "prov" ? "Ritar…" : prov ? "Ändra" : "Förhandsgranska"}
        </button>
        <button type="button" className="m-knapp" disabled={!produkter.length || Boolean(arbetar)} onClick={() => skicka("spara")} data-gruppspara>
          {arbetar === "spara" ? "Bygger…" : grupp ? "Spara" : "Skapa"}
        </button>
      </Sidhuvud>

      <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className={`m-kort grid gap-3 p-3 ${arbetar || laddar ? "m-vanta" : ""}`}>
          <div className="m-bild" style={{ background: "var(--m-tint)" }}>
            <div
              ref={scen}
              className="relative w-full select-none overflow-hidden"
              style={{ aspectRatio: `${bredd} / ${hojd}`, maxHeight: "70vh", maxWidth: `calc(70vh * ${bredd / hojd})`, background: o.bakgrund }}
              onPointerMove={flytta}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
              onPointerDown={() => setVald(null)}
              data-gruppscen
            >
              {prov ? (
                <img src={prov} alt="Gruppbilden" className="absolute inset-0 h-full w-full object-contain" />
              ) : (
                platser.map((p) => {
                  const x = per.get(p.nyckel);
                  if (!x) return null;
                  const [w, h] = [((x.cm * x.kvot) / breddCm) * 100, (x.cm / breddCm) * (bredd / hojd) * 100];
                  return (
                    <button
                      key={p.nyckel}
                      type="button"
                      aria-label={x.namn}
                      aria-pressed={vald === p.nyckel}
                      className={`absolute cursor-move border-0 bg-transparent p-0 ${vald === p.nyckel ? "outline outline-2 outline-offset-2 outline-[var(--m-bla)]" : ""}`}
                      style={{ left: `${p.x * 100 - w / 2}%`, top: `${p.y * 100 - h}%`, width: `${w}%`, height: `${h}%`, touchAction: "none" }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setVald(p.nyckel);
                        drag.current = { nyckel: p.nyckel, fran: punkt(e), start: p };
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                      onKeyDown={(e) => {
                        const s = e.shiftKey ? 0.03 : 0.005;
                        const d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
                        if (!d) return;
                        e.preventDefault();
                        setForm(null);
                        setPlatser((alla) => alla.map((y) => (y.nyckel === p.nyckel ? { ...y, x: y.x + d[0], y: y.y + d[1] } : y)));
                      }}
                      data-gruppdel={p.nyckel}
                    >
                      <img src={x.url} alt="" draggable={false} className="h-full w-full" style={{ filter: "drop-shadow(0 6px 10px rgba(0,0,0,.28))" }} />
                    </button>
                  );
                })
              )}
              {!produkter.length && !laddar ? <p className="m-dam absolute inset-0 grid place-items-center">Välj produkter</p> : null}
            </div>
          </div>
          {fel ? (
            <p role="alert" className="m-fel px-1 pb-1">
              {fel}
            </p>
          ) : null}
        </section>

        <aside className="grid gap-[14px]">
          {v && !prov ? (
            <section className="m-kort grid gap-4 p-5" data-gruppvald>
              <h2 className="m-rubrik2 truncate">{v.namn}</h2>
              {v.okand ? <span className="m-marke m-orange">Höjden är okänd</span> : null}
              <Reglage etikett="Höjd" min={3} max={200} steg={1} varde={Math.round(v.cm)} visa={`${Math.round(v.cm)} cm`} onVal={(cm) => stall(produkter.map((p) => (p.nyckel === v.nyckel ? { ...p, cm, okand: false } : p)))} />
              <div className="m-val">
                <button type="button" disabled={plats <= 0} onClick={() => flyttaIRaden(-1)}>
                  Åt vänster
                </button>
                <button type="button" disabled={plats >= produkter.length - 1} onClick={() => flyttaIRaden(1)}>
                  Åt höger
                </button>
                <button type="button" disabled={djup >= platser.length - 1} onClick={() => flyttaIDjupet(1)}>
                  Framåt
                </button>
                <button type="button" disabled={djup <= 0} onClick={() => flyttaIDjupet(-1)}>
                  Bakåt
                </button>
              </div>
              <button
                type="button"
                className="m-knapp-tyst m-liten m-fara justify-self-start"
                onClick={() => {
                  stall(produkter.filter((p) => p.nyckel !== v.nyckel));
                  setVald(null);
                }}
              >
                Ta bort
              </button>
            </section>
          ) : null}

          <section className="m-kort grid gap-4 p-5">
            <div className="m-falt">
              <label htmlFor="g-sok">Produkter</label>
              <input id="g-sok" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sök" autoComplete="off" />
            </div>
            <ul className="grid grid-cols-4 gap-1.5">
              {traffar.slice(0, VISAS).map((m) => (
                <li key={m.id}>
                  <button type="button" className="m-bild aspect-[4/5] w-full cursor-pointer border-0 p-0 hover:outline hover:outline-2 hover:outline-[var(--m-ink)] disabled:opacity-45" disabled={produkter.length + laddar >= MAX_I_GRUPP} onClick={() => lagg(m)} aria-label={`Lägg till ${m.namn}`} title={m.namn} data-lagg-mall={m.id}>
                    <img src={`/api/v1/bildmallar/${m.id}/foto?w=240`} alt="" loading="lazy" />
                  </button>
                </li>
              ))}
            </ul>
            {!traffar.length ? <p className="m-dam">Inga träffar.</p> : traffar.length > VISAS ? <p className="m-dam text-[12.5px]">{(traffar.length - VISAS).toLocaleString("sv-SE")} till</p> : null}
          </section>

          <section className="m-kort grid gap-4 p-5">
            <Val etikett="Uppställning" val={form} alt={UPPSTALLNINGSFORMER} onVal={(f) => { setForm(f); stall(produkter, f); }} />
            <Val etikett="Produkterna" val={o.skugga} alt={SKUGGOR} onVal={(skugga) => byt({ skugga })} />
            <Val etikett="Format" val={o.format} alt={Object.fromEntries(Object.entries(GRUPPFORMAT).map(([k, f]) => [k, f.namn])) as Record<Gruppformat, string>} onVal={(format) => byt({ format })} />
            <div className="m-falt">
              <span className="m-falt-namn">Bakgrund</span>
              <div className="flex flex-wrap gap-2.5" role="group" aria-label="Bakgrund">
                {Object.entries(BAKGRUNDER).map(([hex, n]) => (
                  <button key={hex} type="button" aria-pressed={o.bakgrund === hex} aria-label={n} title={n} className={`h-8 w-8 cursor-pointer rounded-full border-0 ${o.bakgrund === hex ? "ring-2 ring-[var(--m-ink)] ring-offset-2" : ""}`} style={{ background: hex, boxShadow: o.bakgrund === hex ? undefined : "inset 0 0 0 1px rgba(0,0,0,0.18)" }} onClick={() => byt({ bakgrund: hex })} />
                ))}
                <label title="Egen färg" className={`relative h-8 w-8 rounded-full ${o.bakgrund in BAKGRUNDER ? "" : "ring-2 ring-[var(--m-ink)] ring-offset-2"}`} style={{ background: o.bakgrund in BAKGRUNDER ? "conic-gradient(from 90deg, #E5484D, #F5D90A, #46A758, #0091FF, #8E4EC6, #E5484D)" : o.bakgrund }}>
                  <span className="sr-only">Egen färg</span>
                  <input type="color" value={o.bakgrund.toLowerCase()} onChange={(e) => byt({ bakgrund: e.target.value.toUpperCase() })} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
                </label>
              </div>
            </div>
            <div className="m-falt">
              <label htmlFor="g-namn">Namn</label>
              <input id="g-namn" value={namn} maxLength={80} placeholder={forslag} onChange={(e) => setNamn(e.target.value)} />
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Val<T extends string>({ etikett, val, alt, onVal }: { etikett: string; val: T | null; alt: Readonly<Record<T, string>>; onVal: (v: T) => void }) {
  return (
    <div className="m-falt">
      <span className="m-falt-namn">{etikett}</span>
      <div className="m-filter justify-self-start" role="group" aria-label={etikett}>
        {(Object.keys(alt) as T[]).map((k) => (
          <button key={k} type="button" aria-pressed={val === k} onClick={() => onVal(k)}>
            {alt[k]}
          </button>
        ))}
      </div>
    </div>
  );
}
