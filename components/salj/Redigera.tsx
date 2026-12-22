"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { GruppKort } from "@/components/newwave/mall/Grupp";
import { Punkter, Ruta } from "@/components/newwave/mall/Ruta";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import type { Lank } from "@/lib/salj/delning";
import type { Sidval } from "@/lib/salj/sidor";
import { aterkallaLank, delaLank, spara, taBort } from "./actions";
import { Sidan } from "./Sidan";

export type SidaRad = { id: string; namn: string; klubb: string; med: boolean; rubrik: string; text: string; medText: boolean; forslag: { rubrik: string; text: string } };
export type ProduktRad = { id: string; titel: string; kollektion: string; bild: string; med: boolean };
type P = {
  bas: string;
  oga: React.ReactNode;
  dokument: { id: string; titel: string; slag: "blad" | "katalog" | "presentation"; pris: string; forslag: boolean };
  sidor: SidaRad[];
  ytor: { sida: string; html: string }[];
  /** Klubbens publicerade produkter, när materialet inte är ur ett förslag. */
  klubbar: { id: string; namn: string; produkter: ProduktRad[] }[];
  lankar: Lank[];
  filer: string;
  priser: boolean;
};

const Upp = ({ ner = false }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={ner ? "rotate-180" : ""}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);
const dag = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });

/** Säljmaterialet: sidorna till höger som de blir, och till vänster ordningen, vilka som är med och texterna. */
export function Redigera(p: P) {
  const router = useRouter();
  const [sidor, setSidor] = useState(p.sidor);
  const [vald, setVald] = useState<string | null>(null);
  const [fel, setFel] = useState("");
  const [vantar, start] = useTransition();
  /** Sidorna som de sparas: bara det som skiljer sig från förslaget. */
  const sidval = sidor.map((s) => ({ id: s.id, med: s.med, ...(s.rubrik !== s.forslag.rubrik ? { rubrik: s.rubrik } : {}), ...(s.text !== s.forslag.text ? { text: s.text } : {}) }));
  const visning = useRef<HTMLDivElement>(null);
  const andrat = JSON.stringify(sidor) !== JSON.stringify(p.sidor);
  const flera = p.klubbar.length > 1;
  const satt = (id: string, a: Partial<SidaRad>) => setSidor((l) => l.map((s) => (s.id === id ? { ...s, ...a } : s)));
  const flytta = (i: number, steg: number) =>
    setSidor((l) => {
      const ut = [...l];
      const j = i + steg;
      if (j < 0 || j >= ut.length) return l;
      [ut[i], ut[j]] = [ut[j], ut[i]];
      return ut;
    });
  const valj = (id: string) => {
    setVald((v) => (v === id ? null : id));
    visning.current?.querySelector(`[data-sida="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const kor = (gor: () => Promise<{ fel: string } | { ok: true }>, sedan?: () => void) =>
    start(async () => {
      setFel("");
      const r = await gor().catch(() => ({ fel: "Det gick inte just nu. Försök igen." }));
      if ("fel" in r) setFel(r.fel);
      else {
        sedan?.();
        router.refresh();
      }
    });
  return (
    <div className="m-sida">
      <Sidhuvud oga={p.oga} titel={p.dokument.titel}>
        <Filer bas={p.filer} ppt={p.dokument.slag === "presentation"} sparat={!andrat} />
        <Dela id={p.dokument.id} lankar={p.lankar} />
        <Mer {...p} sidval={andrat ? sidval : undefined} kor={kor} vantar={vantar} />
      </Sidhuvud>
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      <div className="grid items-start gap-[14px] lg:grid-cols-[340px_minmax(0,1fr)]">
        <section className="m-kort m-lista lg:sticky lg:top-6 lg:max-h-[calc(100dvh-48px)] lg:overflow-y-auto">
          <div className="m-list-huvud sticky top-0 z-10 bg-[var(--m-surface)]">
            <h2 className="m-rubrik2">Sidor</h2>
            <button type="button" className="m-knapp m-liten" disabled={!andrat || vantar} onClick={() => kor(() => spara(p.dokument.id, { sidor: sidval }))}>
              {vantar ? "Sparar…" : "Spara"}
            </button>
          </div>
          <ul>
            {sidor.map((s, i) => (
              <li key={s.id} className="border-t border-[var(--m-line)]">
                <div className="grid min-h-[52px] grid-cols-[20px_minmax(0,1fr)_32px_32px] items-center gap-2 px-4">
                  <input type="checkbox" checked={s.med} onChange={(e) => satt(s.id, { med: e.target.checked })} aria-label={`Med: ${s.namn}`} />
                  <button type="button" onClick={() => valj(s.id)} aria-expanded={vald === s.id} className={`min-w-0 py-2 text-left ${s.med ? "" : "text-[var(--m-muted)]"}`}>
                    <span className="block truncate text-[14px] font-semibold">{s.namn}</span>
                    {flera && s.klubb ? <span className="m-dam block truncate text-[12.5px]">{s.klubb}</span> : null}
                  </button>
                  <button type="button" className="m-rund h-8 w-8" disabled={i === 0} aria-label={`Flytta upp ${s.namn}`} onClick={() => flytta(i, -1)}>
                    <Upp />
                  </button>
                  <button type="button" className="m-rund h-8 w-8" disabled={i === sidor.length - 1} aria-label={`Flytta ner ${s.namn}`} onClick={() => flytta(i, 1)}>
                    <Upp ner />
                  </button>
                </div>
                {vald === s.id ? (
                  <div className="grid gap-4 px-4 pb-5 pt-2">
                    <div className="m-falt">
                      <label htmlFor="sm-rubrik">Rubrik</label>
                      <input id="sm-rubrik" value={s.rubrik} maxLength={120} onChange={(e) => satt(s.id, { rubrik: e.target.value })} />
                    </div>
                    {s.medText ? (
                      <div className="m-falt">
                        <label htmlFor="sm-text">Text</label>
                        <textarea id="sm-text" rows={5} value={s.text} maxLength={1200} onChange={(e) => satt(s.id, { text: e.target.value })} />
                      </div>
                    ) : null}
                    {s.rubrik !== s.forslag.rubrik || s.text !== s.forslag.text ? (
                      <button type="button" className="m-knapp-tyst m-liten justify-self-start" onClick={() => satt(s.id, s.forslag)}>
                        Återställ
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
        <div ref={visning} className={`grid min-w-0 gap-[14px] ${vantar ? "opacity-60" : ""}`}>
          {p.ytor.map((y, i) => (
            <div key={i} data-sida={y.sida} className={p.dokument.slag === "presentation" ? "scroll-mt-6" : "mx-auto w-full max-w-[794px] scroll-mt-6"}>
              <Sidan html={y.html} className="rounded-[var(--m-r-sm)] shadow-[0_0_0_1px_var(--m-line)]" />
            </div>
          ))}
          {!p.ytor.length ? <p className="m-kort m-tomt border-t-0">Välj minst en sida.</p> : null}
        </div>
      </div>
    </div>
  );
}

/** Filerna görs på servern: första gången tar det en stund. */
function Filer({ bas, ppt, sparat }: { bas: string; ppt: boolean; sparat: boolean }) {
  return (
    <Ruta knapp={{ label: "Ladda ner", className: "m-knapp-tyst", disabled: !sparat, title: sparat ? undefined : "Spara först" }} titel="Ladda ner">
      <div className="grid gap-2">
        {[
          ["pdf", "PDF"],
          ...(ppt ? [["pptx", "PowerPoint"]] : []),
          ["zip", "Bilder"],
        ].map(([fil, namn]) => (
          <a key={fil} href={`${bas}/${fil}`} className="m-knapp-tyst m-bred" download>
            {namn}
          </a>
        ))}
      </div>
    </Ruta>
  );
}

function Dela({ id, lankar }: { id: string; lankar: Lank[] }) {
  const router = useRouter();
  const [dagar, setDagar] = useState(30);
  const [kopierad, setKopierad] = useState("");
  const [fel, setFel] = useState("");
  const [vantar, start] = useTransition();
  const kopiera = (l: Lank) => navigator.clipboard.writeText(l.url).then(
    () => setKopierad(l.id),
    () => setFel("Det gick inte att kopiera. Markera länken i stället."),
  );
  return (
    <Ruta knapp={{ label: "Dela", className: "m-knapp" }} titel="Dela">
      <div className="grid gap-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <div className="m-falt">
            <label htmlFor="sm-dagar">Gäller i</label>
            <select id="sm-dagar" value={dagar} onChange={(e) => setDagar(Number(e.target.value))}>
              <option value={7}>7 dagar</option>
              <option value={30}>30 dagar</option>
              <option value={90}>90 dagar</option>
            </select>
          </div>
          <button
            type="button"
            className="m-knapp"
            disabled={vantar}
            onClick={() =>
              start(async () => {
                setFel("");
                const r = await delaLank(id, dagar);
                if ("fel" in r) setFel(r.fel);
                router.refresh();
              })
            }
          >
            {vantar ? "Vänta…" : "Ny länk"}
          </button>
        </div>
        {fel ? (
          <p role="alert" className="m-fel">
            {fel}
          </p>
        ) : null}
        <ul className="grid gap-3">
          {lankar.map((l) => (
            <li key={l.id} className="m-kort grid gap-3 p-4">
              <p className="m-dam">
                {[l.skapare, `gäller till ${dag(l.utgar)}`, l.visningar ? `öppnad ${l.visningar} ggr` : "inte öppnad"].join(" · ")}
              </p>
              <input readOnly value={l.url} aria-label="Länken" className="m-in w-full text-[12.5px]" onFocus={(e) => e.target.select()} />
              <div className="grid grid-cols-3 gap-2">
                <button type="button" className="m-knapp-tyst m-liten" onClick={() => void kopiera(l)}>
                  {kopierad === l.id ? "Kopierad" : "Kopiera"}
                </button>
                <a href={l.url} target="_blank" rel="noopener" className="m-knapp-tyst m-liten">
                  Öppna
                </a>
                <button
                  type="button"
                  className="m-knapp-tyst m-liten m-fara"
                  disabled={vantar}
                  onClick={() =>
                    start(async () => {
                      const r = await aterkallaLank(id, l.id);
                      if ("fel" in r) setFel(r.fel);
                      router.refresh();
                    })
                  }
                >
                  Återkalla
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Ruta>
  );
}

/** Det som ändras sällan: titeln, priserna, produkterna, och att ta bort materialet. */
function Mer({ dokument, klubbar, priser, bas, sidval, kor, vantar }: P & { /** Ändringar i sidorna som inte är sparade än: de sparas tillsammans med det här. */ sidval?: Sidval[]; kor: (g: () => Promise<{ fel: string } | { ok: true }>, sedan?: () => void) => void; vantar: boolean }) {
  const router = useRouter();
  const [oppen, setOppen] = useState(false);
  const [titel, setTitel] = useState(dokument.titel);
  const [pris, setPris] = useState(dokument.pris);
  const [val, setVal] = useState<Set<string>>(() => new Set(klubbar.flatMap((k) => k.produkter.filter((r) => r.med).map((r) => r.id))));
  const [oppna, setOppna] = useState<Record<string, boolean>>({});
  const [bort, setBort] = useState(false);
  const stang = () => setOppen(false);
  return (
    <>
      <button type="button" className="m-rund" aria-label="Fler val" aria-haspopup="dialog" onClick={() => setOppen(true)}>
        <Punkter />
      </button>
      <Ruta titel="Fler val" oppen={oppen} onStang={stang} last={vantar} bred>
        <div className="grid gap-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="m-falt">
              <label htmlFor="sm-titel">Titel</label>
              <input id="sm-titel" value={titel} maxLength={120} onChange={(e) => setTitel(e.target.value)} />
            </div>
            <div className="m-falt">
              <label htmlFor="sm-priser">Priser</label>
              <select id="sm-priser" value={pris} onChange={(e) => setPris(e.target.value)}>
                {!dokument.forslag ? <option value="butik">Shoppens, inkl. moms</option> : null}
                {priser || pris === "lista" ? <option value="lista">Prislistans, exkl. moms</option> : null}
                <option value="inga">Inga</option>
              </select>
            </div>
          </div>
          {klubbar.length ? (
            <div className="grid gap-2">
              {klubbar.map((k) => {
                const n = k.produkter.filter((r) => val.has(r.id)).length;
                const alla = n === k.produkter.length;
                return (
                  <GruppKort
                    key={k.id}
                    namn={klubbar.length > 1 ? k.namn : "Produkter"}
                    antal={`${n} av ${k.produkter.length}`}
                    oppen={oppna[k.id] ?? false}
                    onVaxla={() => setOppna((o) => ({ ...o, [k.id]: !o[k.id] }))}
                    slut={
                      <button type="button" className="m-knapp-tyst m-liten shrink-0" onClick={() => setVal((v) => (alla ? new Set([...v].filter((x) => !k.produkter.some((r) => r.id === x))) : new Set([...v, ...k.produkter.map((r) => r.id)])))}>
                        {alla ? "Avmarkera" : "Välj alla"}
                      </button>
                    }
                  >
                    <ul>
                      {k.produkter.map((r) => (
                        <li key={r.id}>
                          <label className="m-rad m-rad-klick grid-cols-[20px_48px_minmax(0,1fr)]">
                            <input type="checkbox" checked={val.has(r.id)} onChange={(e) => setVal((v) => (e.target.checked ? new Set([...v, r.id]) : new Set([...v].filter((x) => x !== r.id))))} />
                            <span className="m-bild h-12 w-12">
                              {/* eslint-disable-next-line @next/next/no-img-element -- mockuperna ritas av sajten själv */}
                              {r.bild ? <img src={r.bild} alt="" loading="lazy" /> : null}
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate font-semibold">{r.titel}</span>
                              <span className="m-dam block truncate">{r.kollektion}</span>
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </GruppKort>
                );
              })}
            </div>
          ) : null}
          <button
            type="button"
            className="m-knapp m-bred"
            disabled={vantar || !titel.trim() || (klubbar.length > 0 && !val.size)}
            onClick={() => kor(() => spara(dokument.id, { titel, ...(pris !== dokument.pris ? { pris } : {}), ...(sidval ? { sidor: sidval } : {}), ...(klubbar.length ? { klubbar: klubbar.map((k) => ({ id: k.id, produkter: k.produkter.filter((r) => val.has(r.id)).map((r) => r.id) })) } : {}) }), stang)}
          >
            {vantar ? "Sparar…" : "Spara"}
          </button>
          <div className="border-t border-[var(--m-line)] pt-5">
            {bort ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-[14px]">Ta bort materialet och dess länkar?</span>
                <button type="button" className="m-knapp-tyst m-liten" onClick={() => setBort(false)}>
                  Behåll
                </button>
                <button type="button" className="m-knapp-tyst m-fara m-liten" disabled={vantar} onClick={() => kor(() => taBort(dokument.id), () => router.push(bas))}>
                  Ta bort
                </button>
              </div>
            ) : (
              <button type="button" className="m-knapp-tyst m-liten m-fara" onClick={() => setBort(true)}>
                Ta bort
              </button>
            )}
          </div>
        </div>
      </Ruta>
    </>
  );
}
