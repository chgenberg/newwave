"use client";

/* eslint-disable @next/next/no-img-element -- motivet och mockupen ritas av servern */
import { useEffect, useRef, useState } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { type Del, type Delar, FLYTT, klubbensRad, rensaDelar, SKALA, TEXT_MAX, type Uppsattning } from "@/lib/delar/regler";
import type { Dellage, Delvy } from "@/lib/delar/tryck";
import { Reglage } from "./JusteraTryck";
import type { SavedDesign } from "./CollectionBuilder";

/** Plagget som trycket ändras på, med samma val som förhandsvisningen har. */
export type Tryckplagg = { klubb: string; sku: string; variant?: string } & Record<string, unknown>;
type Svar = Dellage & { mockupUrl: string; klubbnamn: string; alla: Delar | null; egna?: Delar | null; angra: { alla: number; klubb: number } };
type Omfang = "alla" | "klubb";

const tal = (v: number) => v.toLocaleString("sv-SE", { maximumFractionDigits: 1 });
const lika = (a: Delar | null | undefined, b: Delar | null | undefined) => JSON.stringify(rensaDelar(a)) === JSON.stringify(rensaDelar(b));

async function hamta<T>(url: string, method: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? "Något gick fel.");
  return j;
}

/**
 * Tryckets delar (krav U2 3.3), i steget där kollektionen granskas: varje rad och märke går att göra större, flytta, ge
 * en annan av klubbens färger, skriva om eller dölja – för alla klubbar eller bara en. Bilden ritas av servern, som
 * trycket. Ett wordmark som inte är sparat än blir en egen design när ändringen sparas.
 */
export function TryckDelar({ design, plagget, klubbar, onStang, onDesign, onSparad }: { design: { designId?: string; template?: string; name: string }; plagget: Tryckplagg; klubbar: string[]; onStang: () => void; onDesign: (d: SavedDesign) => void; onSparad: () => void }) {
  const [lage, setLage] = useState<Svar | null>(null);
  const [omfang, setOmfang] = useState<Omfang>("alla");
  const [delar, setDelar] = useState<Delar>({});
  const [vald, setVald] = useState<string | null>(null);
  const [fel, setFel] = useState<string | null>(null);
  const [laddar, setLaddar] = useState(true);
  const [sparar, setSparar] = useState(false);
  const [problem, setProblem] = useState<{ klubb: string; fel: string }[] | null>(null);
  const designId = useRef(design.designId);
  const kalla = () => ({ ...(designId.current ? { designId: designId.current } : { template: design.template }), ...plagget });
  const sparat = (l: Svar, o: Omfang) => (o === "klubb" ? (l.egna !== undefined ? l.egna : l.alla) : l.alla) ?? {};

  /** Läget som det är sparat, för klubben eller för alla. */
  const las = async (o?: Omfang) => {
    setLaddar(true);
    try {
      const l = await hamta<Svar>("/api/v1/craft/delar", "POST", kalla());
      const ny = o ?? (l.egna !== undefined ? "klubb" : "alla");
      setOmfang(ny);
      setDelar(sparat(l, ny));
      setLage(ny === "alla" && l.egna !== undefined ? { ...l, ...(await hamta<Svar>("/api/v1/craft/delar", "POST", { ...kalla(), delar: l.alla })) } : l);
      setFel(null);
      return true;
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Trycket gick inte att hämta.");
      return false;
    } finally {
      setLaddar(false);
    }
  };
  useEffect(() => {
    // Hämtas när rutan öppnas; den monteras om för varje plagg.
    const t = setTimeout(() => void las(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Varje ändring ritas om av servern, och prövas samtidigt mot reglerna för tryck.
  const omgang = useRef(0);
  const andra = (nytt: Delar) => {
    setDelar(nytt);
    setProblem(null);
    const n = ++omgang.current;
    setTimeout(async () => {
      if (n !== omgang.current) return;
      setLaddar(true);
      try {
        const l = await hamta<Svar>("/api/v1/craft/delar", "POST", { ...kalla(), delar: rensaDelar(nytt) });
        if (n !== omgang.current) return;
        setLage(l);
        setFel(null);
      } catch (e) {
        if (n === omgang.current) setFel(e instanceof Error ? e.message : "Trycket gick inte att rita.");
      } finally {
        if (n === omgang.current) setLaddar(false);
      }
    }, 160);
  };

  if (!lage)
    return (
      <Ruta titel="Ändra trycket" bred extra="md:w-[min(980px,calc(100vw-24px))]" oppen onStang={onStang}>
        {fel ? <p role="alert" className="m-fel">{fel}</p> : <div className="m-vanta relative h-[60px]" aria-hidden />}
      </Ruta>
    );

  const set = lage.liten ? "liten" : "stor";
  const u: Uppsattning = delar[set] ?? {};
  const satt = (nyckel: string, d: Partial<Del>) => andra({ ...delar, [set]: { ...u, [nyckel]: { ...u[nyckel], ...d } } });
  const andrad = !lika(delar, sparat(lage, omfang)) || (omfang === "klubb" && lage.egna === undefined && !lika(delar, lage.alla));
  const antalAngra = lage.angra[omfang];

  const byt = (o: Omfang) => {
    setOmfang(o);
    andra(sparat(lage, o));
  };
  async function spara(d: Delar | null) {
    setSparar(true);
    setFel(null);
    try {
      if (!designId.current) {
        const { design: ny } = await hamta<{ design: SavedDesign }>("/api/v1/craft/designs", "POST", { name: design.name.slice(0, 60), template: design.template });
        designId.current = ny.id;
        onDesign(ny);
      }
      const r = await hamta<{ problem: { klubb: string; fel: string }[] }>(`/api/v1/craft/designs/${designId.current}/delar`, "PUT", { ...(omfang === "klubb" ? { klubb: plagget.klubb } : { klubbar }), delar: d === null ? null : (rensaDelar(d) ?? {}), plagget });
      setProblem(r.problem);
      onSparad();
      await las(d === null ? undefined : omfang);
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Kunde inte spara.");
    } finally {
      setSparar(false);
    }
  }
  async function angra() {
    setSparar(true);
    setFel(null);
    setProblem(null);
    try {
      await hamta(`/api/v1/craft/designs/${designId.current}/delar${omfang === "klubb" ? `?klubb=${plagget.klubb}` : ""}`, "DELETE");
      onSparad();
      await las(omfang === "klubb" ? undefined : "alla");
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Kunde inte ångra.");
    } finally {
      setSparar(false);
    }
  }

  const felFor = (nyckel: string) => lage.problem.find((p) => p.nyckel === nyckel)?.fel;
  return (
    <Ruta titel="Ändra trycket" bred extra="md:w-[min(980px,calc(100vw-24px))]" oppen onStang={onStang} last={sparar}>
      <div className="grid gap-5" data-tryckdelar>
        <div className="m-filter justify-self-start" role="group" aria-label="Ändringen gäller">
          <button type="button" aria-pressed={omfang === "alla"} onClick={() => omfang !== "alla" && byt("alla")} data-del-omfang="alla">
            Alla klubbar
          </button>
          <button type="button" aria-pressed={omfang === "klubb"} onClick={() => omfang !== "klubb" && byt("klubb")} data-del-omfang="klubb">
            Bara {lage.klubbnamn}
          </button>
        </div>
        {/* Ett wordmark har en egen, enklare version för små tryck, och de ändras var för sig. */}
        {lage.delar.some((d) => d.slag === "motiv") ? null : <p className="m-dam -mt-2" data-del-version>{lage.liten ? "Gäller tryck upp till 10 cm breda. Större tryck ändras för sig." : "Gäller tryck över 10 cm breda. Mindre tryck ändras för sig."}</p>}
        <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_350px] md:gap-7">
          <div className="sticky -top-7 z-10 -mx-1 grid gap-3 bg-[var(--m-surface)] px-1 pb-2 md:top-0 md:pb-0">
            {/* Motivet på plaggets färg. Delarna går att klicka på direkt i bilden. */}
            <div className={`relative grid aspect-[4/3] place-items-center overflow-hidden rounded-[var(--m-r-sm)] shadow-[inset_0_0_0_1px_var(--m-line)] max-md:max-h-[34vh] ${laddar ? "m-vanta" : ""}`} style={{ background: lage.bakgrund }}>
              <div className="relative" style={lage.kvot > 4 / 3 ? { width: "84%", aspectRatio: lage.kvot } : { height: "84%", aspectRatio: lage.kvot }}>
                <img src={lage.bild} alt="Trycket" className="absolute inset-0 h-full w-full" data-del-bild />
                {[...lage.delar]
                  .filter((d) => d.ruta)
                  // De små delarna överst, så att de går att träffa.
                  .sort((a, b) => b.ruta!.w * b.ruta!.h - a.ruta!.w * a.ruta!.h)
                  .map((d) => (
                    <button
                      key={d.nyckel}
                      type="button"
                      aria-label={d.namn}
                      aria-pressed={vald === d.nyckel}
                      onClick={() => setVald(d.nyckel)}
                      className={`absolute rounded-[4px] ${vald === d.nyckel ? "outline outline-2 outline-offset-2 outline-[var(--m-accent)]" : "hover:outline hover:outline-1 hover:outline-offset-2 hover:outline-[var(--m-line-2)]"}`}
                      style={{ left: `${d.ruta!.x * 100}%`, top: `${d.ruta!.y * 100}%`, width: `${d.ruta!.w * 100}%`, height: `${d.ruta!.h * 100}%` }}
                    />
                  ))}
              </div>
            </div>
            <div className="hidden grid-cols-[220px_minmax(0,1fr)] items-start gap-5 md:grid">
              <div className="m-bild aspect-square shadow-[inset_0_0_0_1px_var(--m-line)]">
                <img src={lage.mockupUrl.replace(/([?&])s=\d+/, "$1s=480")} alt="Plagget med trycket" data-del-mockup />
              </div>
              <dl className="m-uppgifter">
                <div>
                  <dt>Trycket</dt>
                  <dd className="tabular-nums">
                    {tal(lage.breddCm)} × {tal(lage.hojdCm)} cm
                  </dd>
                </div>
              </dl>
            </div>
          </div>
          <div className="grid gap-4">
            <ul className="m-kort m-lista shadow-[inset_0_0_0_1px_var(--m-line)]">
              {lage.delar.map((d) => (
                <li key={d.nyckel} className="border-t border-[var(--m-line)] first:border-t-0">
                  <div className="flex min-h-[52px] items-center gap-3 px-4">
                    <button type="button" className="min-w-0 flex-1 py-3 text-left" aria-expanded={vald === d.nyckel} onClick={() => setVald((v) => (v === d.nyckel ? null : d.nyckel))} data-del={d.nyckel}>
                      <span className={`block truncate font-semibold ${d.ruta ? "" : "text-[var(--m-muted)]"}`}>{d.namn}</span>
                      {felFor(d.nyckel) ? <span className="m-fel block text-[12.5px]">{felFor(d.nyckel)}</span> : null}
                    </button>
                    {d.slag !== "motiv" ? <button type="button" role="switch" aria-checked={Boolean(d.ruta)} aria-label={`Visa ${d.namn}`} className="m-brytare" onClick={() => satt(d.nyckel, { dold: d.ruta ? true : undefined })} data-del-visa={d.nyckel} /> : null}
                  </div>
                  {vald === d.nyckel && d.ruta ? <Reglagen d={d} v={u[d.nyckel] ?? {}} skriv={omfang === "klubb" || !klubbensRad(d.nyckel)} onVal={(x) => satt(d.nyckel, x)} /> : null}
                </li>
              ))}
            </ul>
            {felFor("") ? (
              <p role="alert" className="m-fel">
                {felFor("")}
              </p>
            ) : null}
            {fel ? (
              <p role="alert" className="m-fel" data-del-fel>
                {fel}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="m-knapp" disabled={!andrad || sparar || laddar || Boolean(lage.problem.length)} onClick={() => spara(delar)} data-del-spara>
                {sparar ? "Sparar…" : "Spara"}
              </button>
              {antalAngra && !andrad ? (
                <button type="button" className="m-knapp-tyst" disabled={sparar} onClick={angra} data-del-angra>
                  Ångra
                </button>
              ) : null}
              {Object.keys(rensaDelar({ [set]: u })?.[set] ?? {}).length ? (
                <button type="button" className="m-knapp-tyst" disabled={sparar} onClick={() => andra({ ...delar, [set]: undefined })} data-del-nollstall>
                  Som i designen
                </button>
              ) : null}
              {omfang === "klubb" && lage.egna !== undefined ? (
                <button type="button" className="m-knapp-tyst" disabled={sparar} onClick={() => spara(null)}>
                  Som för alla klubbar
                </button>
              ) : null}
            </div>
            {problem?.length ? (
              <ul className="grid gap-1" data-del-problem>
                {problem.map((p) => (
                  <li key={p.klubb} className="m-fel">
                    {p.klubb}: {p.fel}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </div>
    </Ruta>
  );
}

/** Reglagen för en del av trycket. Bildmallarnas verktyg använder samma. */
export function Reglagen({ d, v, skriv, onVal }: { d: Delvy; v: Del; skriv: boolean; onVal: (d: Partial<Del>) => void }) {
  const motiv = d.slag === "motiv";
  return (
    <div className="grid gap-3.5 px-4 pb-4">
      {d.text !== undefined && skriv ? <input value={v.text ?? ""} onChange={(e) => onVal({ text: e.target.value })} maxLength={TEXT_MAX} placeholder={d.namn} aria-label="Text" className="m-in" data-del-text /> : null}
      {motiv ? null : (
        <>
          <Reglage etikett="Storlek" min={SKALA.min} max={SKALA.max} steg={0.05} varde={v.skala ?? 1} visa={d.hojdCm ? `${tal(d.hojdCm)} cm` : `${Math.round((v.skala ?? 1) * 100)} %`} onVal={(skala) => onVal({ skala })} />
          <Reglage etikett="Sidled" min={-FLYTT} max={FLYTT} steg={10} varde={v.x ?? 0} visa={!v.x ? "Som i designen" : v.x < 0 ? "Vänster" : "Höger"} onVal={(x) => onVal({ x })} />
          <Reglage etikett="Höjdled" min={-FLYTT} max={FLYTT} steg={10} varde={v.y ?? 0} visa={!v.y ? "Som i designen" : v.y < 0 ? "Högre" : "Lägre"} onVal={(y) => onVal({ y })} />
        </>
      )}
      {d.farger && d.farger.length > 1 ? (
        <div className="flex gap-2.5" role="group" aria-label="Färg">
          {d.farger.map((f) => {
            const pa = f.hex === d.hex;
            return <button key={f.id} type="button" aria-pressed={pa} aria-label={f.hex} title={f.hex} onClick={() => onVal({ farg: f.id })} className={`h-8 w-8 rounded-full ${pa ? "ring-2 ring-[var(--m-ink)] ring-offset-2" : "hover:ring-1 hover:ring-[var(--m-line-2)] hover:ring-offset-1"}`} style={{ background: f.hex, boxShadow: pa ? undefined : "inset 0 0 0 1px rgba(0,0,0,0.18)" }} data-del-farg={f.id} />;
          })}
        </div>
      ) : null}
    </div>
  );
}
