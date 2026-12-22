"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { beloppen, kr, krPris, prisSaknasText } from "@/lib/b2b/belopp";
import { type LeveransFel, leveransFel } from "@/lib/b2b/leverans";
import type { B2bOrder, Brist, Leverans, SortimentRad } from "@/lib/b2b/order";
import { KATEGORI_NAMN } from "@/lib/oversikt/kategori";
import { GruppKort } from "@/components/newwave/mall/Grupp";
import { perKollektion, sok } from "@/components/newwave/mall/grupper";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import { sparaBestallning } from "./actions";
import { Laglista, type Lagrad } from "./Laglista";

const MOMS = 0.25;
const nyckel = (id: string, size: string) => `${id}\n${size}`;

const LEVERANSFALT: [keyof Leverans, string, string?][] = [
  ["namn", "Mottagare"],
  ["foretag", "Företag eller förening"],
  ["adress", "Adress"],
  ["postnr", "Postnummer", "sm:col-span-1"],
  ["ort", "Ort", "sm:col-span-1"],
  ["kontakt", "Kontaktperson"],
  ["telefon", "Telefon"],
  ["epost", "E-post"],
];

/**
 * Raderna där lagret inte räcker. Två tryck på samma plagg i samma färg och storlek delar på samma lager, precis som på
 * servern (lib/b2b/order.ts sammanstall).
 */
function bristerna(sortiment: SortimentRad[], antal: Record<string, number>): Brist[] {
  const kvar = new Map<string, number>();
  return sortiment.flatMap((p) =>
    p.storlekar.flatMap((s) => {
      const vill = antal[nyckel(p.clubProductId, s.size)] ?? 0;
      if (!vill || s.available === null) return [];
      const k = `${p.sku}\n${p.farg?.hex ?? p.farg?.namn ?? ""}\n${s.size}`;
      const finns = kvar.get(k) ?? s.available;
      kvar.set(k, Math.max(0, finns - vill));
      return vill > finns ? [{ clubProductId: p.clubProductId, title: p.title, size: s.size, antal: vill, finns, ...(s.eta ? { eta: s.eta } : {}) }] : [];
    }),
  );
}

const bristText = (b: Brist) => (b.finns ? `${b.finns} av ${b.antal} st i lager` : "Slut i lager");

/**
 * Beställningen (krav 11.2–11.3, 15.2–15.3): klubbens godkända sortiment med antal per storlek, och sammanställningen
 * med priser, minsta antal, lager och villkor före bekräftelsen. Servern räknar om allt när ordern sparas, och räcker
 * inte lagret får den som beställer välja före bekräftelsen. `priser`: får se priser. `kunder`: företagen ordern kan
 * läggas för (personalen och säljaren); valet laddar om sidan med kundens priser.
 */
export function Bestall({ klubb, sortiment, villkor, utkast, sida, ordrarBas, priser = true, kunder = [], kundId = null }: { klubb: { id: string; namn: string }; sortiment: SortimentRad[]; villkor: string; utkast?: B2bOrder; sida: string; ordrarBas: string; priser?: boolean; kunder?: { id: string; namn: string }[]; kundId?: string | null }) {
  const router = useRouter();
  const sokvag = usePathname();
  const parametrar = useSearchParams();
  const [utanNamn, setAntal] = useState<Record<string, number>>(() => Object.fromEntries((utkast?.rader ?? []).filter((r) => !r.personlig).map((r) => [nyckel(r.clubProductId, r.size ?? "One size"), r.qty])));
  /** Plaggen med namn och nummer, en rad per person, per produkt. */
  const [lag, setLag] = useState<Record<string, Lagrad[]>>(() => {
    const ut: Record<string, Lagrad[]> = {};
    for (const r of utkast?.rader ?? []) if (r.personlig) (ut[r.clubProductId] ??= []).push({ size: r.size ?? "One size", namn: r.personlig.namn, nummer: r.personlig.nummer ?? "", qty: r.qty, ...(r.personlig.text ? { text: r.personlig.text } : {}) });
    return ut;
  });
  /** Alla plagg per storlek, med och utan namn: det som räknas mot lagret, priset och minsta antal. */
  const antal = useMemo(() => {
    const ut = { ...utanNamn };
    for (const [id, l] of Object.entries(lag)) for (const r of l) ut[nyckel(id, r.size)] = (ut[nyckel(id, r.size)] ?? 0) + r.qty;
    return ut;
  }, [utanNamn, lag]);
  const [leverans, setLeverans] = useState<Partial<Leverans>>(utkast?.leverans ?? {});
  const [referens, setReferens] = useState(utkast?.referens ?? "");
  const [notering, setNotering] = useState(utkast?.notering ?? "");
  const [fel, setFel] = useState<string | null>(null);
  /** Fälten kontrolleras när ordern bekräftas, och sedan medan de rättas. */
  const [provad, setProvad] = useState(false);
  /** Utkastet som sparades även om bekräftelsen fick nej: nästa försök fortsätter på det. */
  const [sparadId, setSparadId] = useState(utkast?.id);
  const levFel: LeveransFel = provad ? leveransFel(leverans) : {};
  const [q, setQ] = useState("");
  const [baraVal, setBaraValda] = useState(false);
  /** Öppnade kollektioner och produkter. Produkterna i ett utkast står öppna från början. */
  const [oppna, setOppna] = useState<Record<string, boolean>>(() => Object.fromEntries((utkast?.rader ?? []).map((r) => [r.clubProductId, true])));
  const [vantar, start] = useTransition();
  /** Servern sa att lagret inte räcker: raderna i rutan före bekräftelsen. */
  const [brister, setBrister] = useState<Brist[] | null>(null);
  const saknas = useMemo(() => bristerna(sortiment, antal), [sortiment, antal]);

  const sam = useMemo(() => {
    const per = sortiment.map((p) => {
      const st = p.storlekar.reduce((s, x) => s + (antal[nyckel(p.clubProductId, x.size)] ?? 0), 0);
      return { p, antal: st, summa: p.pris === null ? null : p.pris * st, underMin: st > 0 && st < p.minQty };
    });
    const valda = per.filter((x) => x.antal > 0);
    const netto = valda.reduce((s, x) => s + (x.summa ?? 0), 0);
    return { valda, netto, moms: netto * MOMS, prisSaknas: valda.some((x) => x.summa === null), underMin: valda.filter((x) => x.underMin), styck: valda.reduce((s, x) => s + x.antal, 0) };
  }, [antal, sortiment]);

  const styck = new Map(sam.valda.map((x) => [x.p.clubProductId, x.antal]));
  const baraValda = baraVal && sam.valda.length > 0;
  const grupper = perKollektion(sok(baraValda ? sortiment.filter((p) => styck.has(p.clubProductId)) : sortiment, q, (p) => [p.title, p.designName, p.sku, KATEGORI_NAMN[p.kategori]]));
  // Den senaste kollektionen står öppen; en sökning eller "Valda" visar allt som matchar.
  const forsta = sortiment[0]?.designId;
  const arOppen = (id: string) => (q.trim() || baraValda ? true : (oppna[id] ?? (id === forsta || sam.valda.some((x) => x.p.designId === id))));

  const rader = () => [
    ...Object.entries(utanNamn)
      .filter(([, q]) => q > 0)
      .map(([k, qty]) => {
        const [clubProductId, size] = k.split("\n");
        return { clubProductId, size, qty };
      }),
    ...Object.entries(lag).flatMap(([clubProductId, l]) => l.map((r) => ({ clubProductId, size: r.size, qty: r.qty, ...(r.namn ? { namn: r.namn } : {}), ...(r.nummer ? { nummer: r.nummer } : {}), ...(r.text ? { text: r.text } : {}) }))),
  ];

  const bytKund = (id: string) => {
    const q = new URLSearchParams(parametrar);
    if (id) q.set("kund", id);
    else q.set("kund", "ingen");
    router.replace(`${sokvag}?${q}`, { scroll: false });
  };

  const skicka = (bekrafta: boolean, godtaBrist = false) => {
    setFel(null);
    if (bekrafta) {
      setProvad(true);
      const forsta = LEVERANSFALT.find(([k]) => leveransFel(leverans)[k]);
      if (forsta) return document.getElementById(`lev-${forsta[0]}`)?.focus();
    }
    start(async () => {
      const r = await sparaBestallning({ id: sparadId, clubId: klubb.id, rader: rader(), leverans, referens, notering, kundId, bekrafta, godtaBrist, sida });
      if ("fel" in r) {
        if (r.id) setSparadId(r.id);
        if (r.brister?.length) return setBrister(r.brister);
        setBrister(null);
        return setFel(r.fel);
      }
      router.push(`${ordrarBas}/${r.id}`);
    });
  };
  const belopp = beloppen(sam.netto, sam.moms, sam.prisSaknas, !sam.valda.some((x) => x.summa === null && !x.p.egen));

  return (
    <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="grid min-w-0 gap-[14px]">
        {sortiment.length ? (
          <>
            <div className="m-verktyg">
              <SearchBox mall value={q} onChange={setQ} placeholder={`Sök bland ${sortiment.length} produkter`} />
              {sam.valda.length ? (
                <div className="m-filter" role="group" aria-label="Visa">
                  <button type="button" aria-pressed={!baraValda} onClick={() => setBaraValda(false)}>
                    Alla
                  </button>
                  <button type="button" aria-pressed={baraValda} onClick={() => setBaraValda(true)}>
                    Valda <small>{sam.valda.length}</small>
                  </button>
                </div>
              ) : null}
            </div>
            {grupper.map((g) => {
              const valda = g.rader.reduce((n, p) => n + (styck.get(p.clubProductId) ?? 0), 0);
              return (
                <GruppKort key={g.id} namn={g.namn} antal={`${g.rader.length} ${g.rader.length === 1 ? "produkt" : "produkter"}`} slut={valda ? <span className="m-antal">{valda} st</span> : null} oppen={arOppen(g.id)} onVaxla={() => setOppna((o) => ({ ...o, [g.id]: !arOppen(g.id) }))}>
                  <ul>
                    {g.rader.map((p) => (
                      <Produkt key={p.clubProductId} p={p} priser={priser} antal={utanNamn} lag={p.personlig ? <Laglista clubId={klubb.id} sida={sida} p={p} rader={lag[p.clubProductId] ?? []} onSpara={(r) => setLag((l) => ({ ...l, [p.clubProductId]: r }))} /> : null} styck={styck.get(p.clubProductId) ?? 0} oppen={oppna[p.clubProductId] ?? false} onVaxla={() => setOppna((o) => ({ ...o, [p.clubProductId]: !o[p.clubProductId] }))} onAntal={(k, n) => setAntal((x) => ({ ...x, [k]: n }))} />
                    ))}
                  </ul>
                </GruppKort>
              );
            })}
            {!grupper.length ? <p className="m-kort m-tomt border-t-0">Inga produkter matchar.</p> : null}
          </>
        ) : (
          <p className="m-kort m-tomt">Klubben har inga publicerade produkter än.</p>
        )}
      </div>

      <aside className="grid gap-[14px] lg:sticky lg:top-6">
        <section className="m-kort m-lista">
          <div className="m-list-huvud">
            <h2 className="m-rubrik2">{klubb.namn}</h2>
            {sam.styck ? <span className="m-antal">{sam.styck}</span> : null}
          </div>
          {sam.valda.length ? (
            <ul>
              {sam.valda.map((x) => (
                <li key={x.p.clubProductId} className="m-rad min-h-[52px] grid-cols-[minmax(0,1fr)_auto]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{x.p.title}</span>
                    <span className={x.underMin ? "text-[13px] font-semibold text-[var(--m-danger)]" : "m-dam"}>
                      {x.antal} st{x.p.farg ? ` · ${x.p.farg.namn}` : ""}
                      {x.underMin ? ` · minst ${x.p.minQty}` : ""}
                    </span>
                    {saknas
                      .filter((b) => b.clubProductId === x.p.clubProductId)
                      .map((b) => (
                        <span key={b.size} className="m-fel block text-[13px]">
                          {b.size}: {bristText(b).toLowerCase()}
                        </span>
                      ))}
                  </span>
                  {priser ? <span className="font-semibold">{x.summa === null ? "–" : kr(x.summa)}</span> : <span />}
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-tomt">Ange antal per storlek.</p>
          )}
          {priser ? (
            <dl className="m-uppgifter border-t border-[var(--m-line)] px-6 pb-2">
              <div className="border-t-0">
                <dt>Netto</dt>
                <dd className="text-right font-semibold">{belopp.netto}</dd>
              </div>
              <div>
                <dt>Moms 25 %</dt>
                <dd className="text-right">{belopp.moms}</dd>
              </div>
              <div>
                <dt>Totalt</dt>
                <dd className="text-right text-[18px] font-extrabold">{belopp.totalt}</dd>
              </div>
            </dl>
          ) : null}
        </section>

        {kunder.length ? (
          <section className="m-kort p-5">
            <div className="m-falt">
              <label htmlFor="b2b-kund">Kund</label>
              <select id="b2b-kund" value={kundId ?? ""} onChange={(e) => bytKund(e.target.value)} className="m-in">
                <option value="">{klubb.namn}</option>
                {kunder.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.namn}
                  </option>
                ))}
              </select>
            </div>
          </section>
        ) : null}

        <section className="m-kort grid gap-4 p-5">
          <h2 className="m-rubrik2">Leverans</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {LEVERANSFALT.map(([k, namn, bredd]) => (
              <div key={k} className={`m-falt ${bredd ?? "sm:col-span-2"}`}>
                <label htmlFor={`lev-${k}`}>{namn}</label>
                <input id={`lev-${k}`} value={leverans[k] ?? ""} type={k === "epost" ? "email" : k === "telefon" ? "tel" : "text"} inputMode={k === "postnr" ? "numeric" : undefined} aria-invalid={levFel[k] ? true : undefined} aria-describedby={levFel[k] ? `lev-${k}-fel` : undefined} onChange={(e) => setLeverans((l) => ({ ...l, [k]: e.target.value }))} autoComplete="off" />
                {levFel[k] ? (
                  <span id={`lev-${k}-fel`} className="m-fel text-[12.5px]">
                    {levFel[k]}
                  </span>
                ) : null}
              </div>
            ))}
            <div className="m-falt sm:col-span-2">
              <label htmlFor="b2b-ref">Er referens</label>
              <input id="b2b-ref" value={referens} onChange={(e) => setReferens(e.target.value)} autoComplete="off" />
            </div>
            <div className="m-falt sm:col-span-2">
              <label htmlFor="b2b-not">Meddelande</label>
              <textarea id="b2b-not" rows={2} value={notering} onChange={(e) => setNotering(e.target.value)} />
            </div>
          </div>
          <p className="m-dam whitespace-pre-line text-[12.5px] leading-[1.5]">{villkor}</p>
          {fel ? (
            <p role="alert" className="m-fel">
              {fel}
            </p>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" className="m-knapp-tyst" disabled={vantar || !sam.valda.length} onClick={() => skicka(false)}>
              Spara utkast
            </button>
            <button type="button" className="m-knapp" disabled={vantar || !sam.valda.length || sam.underMin.length > 0} onClick={() => skicka(true)}>
              {vantar ? "Skickar…" : "Bekräfta order"}
            </button>
          </div>
        </section>
      </aside>

      <Ruta oppen={Boolean(brister)} onStang={() => setBrister(null)} titel="Lagret räcker inte" last={vantar}>
        <div className="grid gap-5">
          <ul className="m-kort m-lista">
            {(brister ?? []).map((b) => (
              <li key={`${b.clubProductId}-${b.size}`} className="m-rad min-h-[56px] grid-cols-[minmax(0,1fr)_auto]">
                <span className="min-w-0">
                  <span className="block font-semibold">{b.title}</span>
                  <span className="m-dam">
                    {b.size} · {b.eta ? `fler väntas ${new Date(`${b.eta.slice(0, 10)}T12:00:00`).toLocaleDateString("sv-SE", { day: "numeric", month: "long" })}` : `${b.antal - b.finns} st restnoteras`}
                  </span>
                </span>
                <span className="m-fel">{bristText(b)}</span>
              </li>
            ))}
          </ul>
          <div className="grid gap-2">
            <button type="button" className="m-knapp m-bred" disabled={vantar} onClick={() => skicka(true, true)}>
              {vantar ? "Skickar…" : "Beställ ändå"}
            </button>
            <button type="button" className="m-knapp-tyst m-bred" disabled={vantar} onClick={() => setBrister(null)}>
              Ändra antalet
            </button>
          </div>
        </div>
      </Ruta>
    </div>
  );
}

/** En produkt: raden med priset och antalet, och storlekarna när den är öppen. */
function Produkt({ p, priser, antal, lag, styck, oppen, onVaxla, onAntal }: { p: SortimentRad; priser: boolean; antal: Record<string, number>; /** Knappen för namn och nummer, på plagg som har det. */ lag?: React.ReactNode; styck: number; oppen: boolean; onVaxla: () => void; onAntal: (nyckel: string, n: number) => void }) {
  const under = styck > 0 && styck < p.minQty;
  const slut = p.storlekar.length > 0 && p.storlekar.every((s) => s.state === "slut");
  return (
    <li className={styck ? "shadow-[inset_3px_0_0_var(--m-accent)]" : ""}>
      <button type="button" onClick={onVaxla} aria-expanded={oppen} className="m-rad m-rad-klick grid-cols-[56px_minmax(0,1fr)_auto]">
        <span className="m-bild h-14 w-14">
          {/* eslint-disable-next-line @next/next/no-img-element -- mockuperna ritas av sajten själv */}
          {p.mockupUrl ? <img src={p.mockupUrl.replace("&s=800", "&s=480")} alt="" loading="lazy" /> : null}
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 font-semibold sm:line-clamp-1">{p.title}</span>
          <span className={under ? "text-[13px] font-semibold text-[var(--m-danger)]" : "m-dam block"}>
            {under
              ? `Minst ${p.minQty} st av den här produkten`
              : [p.farg?.namn, p.nwNr ?? p.sku, p.egen ? "egen produkt" : null, priser ? (p.pris === null ? prisSaknasText(p.egen) : `${krPris(p.pris)} / st exkl. moms`) : null, `minst ${p.minQty} st`, slut ? "slut, restnoteras" : null].filter(Boolean).join(" · ")}
          </span>
        </span>
        {styck ? <span className="m-antal">{styck} st</span> : <span className="m-dam text-[13px] font-semibold text-[var(--m-ink)]">{oppen ? "Stäng" : "Välj antal"}</span>}
      </button>
      {oppen ? (
        <div className="flex flex-wrap gap-2 px-6 pb-5 sm:pl-[94px]">
          {p.storlekar.map((s) => {
            const k = nyckel(p.clubProductId, s.size);
            const id = `antal-${p.clubProductId}-${s.size}`;
            return (
              <label key={s.size} htmlFor={id} className="grid w-[76px] gap-1 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-2 shadow-[inset_0_0_0_1px_var(--m-line)] focus-within:shadow-[inset_0_0_0_2px_var(--m-accent)]">
                <span className="flex items-center justify-between font-[family-name:var(--m-mono)] text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--m-muted)]">
                  {s.size}
                  {s.state === "slut" ? <span className="h-1.5 w-1.5 rounded-full bg-[var(--m-rod)]" title="Slut i lager – restnoteras" /> : s.state === "få kvar" ? <span className="h-1.5 w-1.5 rounded-full bg-[var(--m-orange)]" title={`${s.available} kvar`} /> : null}
                </span>
                <input
                  id={id}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100000}
                  value={antal[k] || ""}
                  placeholder="0"
                  onChange={(e) => onAntal(k, Math.max(0, Math.min(100000, Math.floor(Number(e.target.value) || 0))))}
                  className="w-full bg-transparent text-[16px] font-semibold tabular-nums outline-none"
                />
              </label>
            );
          })}
          {lag ? <div className="w-full pt-1">{lag}</div> : null}
        </div>
      ) : null}
    </li>
  );
}
