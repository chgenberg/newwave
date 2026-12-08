"use client";

import { useMemo, useState } from "react";
import type { ButikRad, Rad } from "@/lib/prisbevakning/rapport";
import { Info } from "./Info";

/**
 * Crafts prisbevakning: aktuella priser per artikel, land och butik (med länk och källa på varje rad), och hur priserna
 * har rört sig mellan körningarna. Filtren gäller båda flikarna och Excel-exporten följer samma data.
 */

const SIDA = 12;
const kr = (n: number, valuta: string) => `${n.toLocaleString("sv-SE", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })} ${valuta}`;
const eur = (n: number | null) => (n === null ? "" : `${n.toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`);
const pct = (n: number | null) => (n === null || !Number.isFinite(n) ? "–" : `${n > 0.0005 ? "+" : n < -0.0005 ? "−" : ""}${Math.abs(n * 100).toLocaleString("sv-SE", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} %`);
/** Mot riktpriset: minst 10 % under är rött, lite under gult (samma som i Excel). */
const ton = (n: number | null) => (n === null ? "text-[#6E6E73]" : n <= -0.1 ? "text-[#B3261E]" : n < -0.005 ? "text-[#8A5300]" : "text-[#6E6E73]");
/** Förändring över tid, som i prototypen: dyrare rött, billigare grönt. */
const tonAndring = (n: number | null) => (n === null ? "text-[#6E6E73]" : n > 0.0005 ? "text-[#B3261E]" : n < -0.0005 ? "text-[#0B6B3A]" : "text-[#6E6E73]");
const datum = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short" });
const PERIOD: Record<string, { dagar: number; namn: string }> = { "1": { dagar: 31, namn: "Senaste månaden" }, "3": { dagar: 92, namn: "Senaste 3 månaderna" }, "0": { dagar: 100_000, namn: "Hela perioden" } };

type Val = { q: string; produkt: string; land: string; butik: string; sort: string; sida: number };
const START: Val = { q: "", produkt: "", land: "", butik: "", sort: "pris", sida: 0 };

function Kort({ rubrik, varde, not, accent = false }: { rubrik: string; varde: string; not: string; accent?: boolean }) {
  return (
    <div className={`rounded-2xl border px-4 py-3 ${accent ? "border-transparent bg-[#F2F2F0]" : "border-[rgba(17,17,17,0.08)] bg-white"}`}>
      <span className="block text-[12px] font-medium text-[#6E6E73]">{rubrik}</span>
      <strong className="block text-[26px] font-semibold tracking-[-0.03em] text-[#1D1D1F]">{varde}</strong>
      <small className="block text-[11.5px] text-[#86868B]">{not}</small>
    </div>
  );
}

function Valj({ etikett, value, onChange, children }: { etikett: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <label className="grid gap-1 text-[12px] font-medium text-[#3A3A3C]">
      {etikett}
      <select value={value} onChange={(e) => onChange(e.target.value)} className="h-9 w-full min-w-0 rounded-lg border border-[rgba(17,17,17,0.12)] bg-white px-2 text-[13px] text-[#1D1D1F] outline-none focus:ring-2 focus:ring-[var(--club)]">
        {children}
      </select>
    </label>
  );
}

export function Prisbevakning({ rader, butiker }: { rader: Rad[]; butiker: ButikRad[] }) {
  const [v, setV] = useState<Val>(START);
  const [flik, setFlik] = useState<"nu" | "historik">("nu");
  const [period, setPeriod] = useState("0");
  const [grupp, setGrupp] = useState<"total" | "land" | "butik">("total");
  const satt = (del: Partial<Val>) => setV((x) => ({ ...x, ...del, sida: "sida" in del ? del.sida! : 0 }));

  const produkter = useMemo(() => [...new Map(rader.map((r) => [r.nyckel, `${r.produkt} · ${r.artikelnr}-${r.fargkod}`])).entries()].sort((a, b) => a[1].localeCompare(b[1], "sv")), [rader]);
  const lander = useMemo(() => [...new Set(rader.map((r) => r.landNamn))].sort((a, b) => a.localeCompare(b, "sv")), [rader]);
  const butikerIVal = useMemo(() => [...new Map(rader.filter((r) => !v.land || r.landNamn === v.land).map((r) => [r.butikId, `${r.butik} (${r.landNamn})`])).entries()].sort((a, b) => a[1].localeCompare(b[1], "sv")), [rader, v.land]);

  const urval = useMemo(() => {
    const q = v.q.toLocaleLowerCase("sv").trim();
    return rader.filter((r) => (!v.produkt || r.nyckel === v.produkt) && (!v.land || r.landNamn === v.land) && (!v.butik || r.butikId === v.butik) && (!q || [r.produkt, r.artikelnr, `${r.artikelnr}-${r.fargkod}`, r.butik, r.landNamn, r.ean].some((s) => s.toLocaleLowerCase("sv").includes(q))));
  }, [rader, v]);

  const sorterad = useMemo(() => {
    const s = [...urval];
    const e = (r: Rad) => r.prisEur ?? Infinity;
    if (v.sort === "pris") s.sort((a, b) => e(a) - e(b));
    if (v.sort === "avvikelse") s.sort((a, b) => (a.avvikelse ?? 9) - (b.avvikelse ?? 9));
    if (v.sort === "ner") s.sort((a, b) => (a.forandring ?? 9) - (b.forandring ?? 9));
    if (v.sort === "upp") s.sort((a, b) => (b.forandring ?? -9) - (a.forandring ?? -9));
    if (v.sort === "namn") s.sort((a, b) => a.produkt.localeCompare(b.produkt, "sv") || e(a) - e(b));
    return s;
  }, [urval, v.sort]);

  const butiksrader = urval.filter((r) => !r.egen);
  const sidor = Math.max(1, Math.ceil(sorterad.length / SIDA));
  const sida = Math.min(v.sida, sidor - 1);
  const visade = sorterad.slice(sida * SIDA, sida * SIDA + SIDA);
  const lagst = urval.reduce<Rad | null>((m, r) => (r.prisEur !== null && (!m || r.prisEur < (m.prisEur ?? Infinity)) ? r : m), null);
  const underRikt = butiksrader.filter((r) => r.avvikelse !== null && r.avvikelse < -0.005).length;
  const korningar = [...new Set(rader.flatMap((r) => r.historik.map((h) => h.tid.slice(0, 10))))].sort();
  const senast = korningar.at(-1);
  const blockerade = butiker.filter((b) => b.status === "Blockerad");

  return (
    <div className="nw-page">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#6E6E73]">Prisbevakning · {lander.join(", ") || "inga länder än"}</p>
          <h1 className="mt-1 flex items-center gap-2 text-[30px] font-semibold tracking-[-0.035em] text-[#1D1D1F] sm:text-[38px]">
            Craft prisbevakning
            <Info label="Om prisbevakningen">
              Varje vecka läses Crafts sortiment hos butikerna i varje land. Priset hämtas från butikens egen produktsida, och varje rad har länken dit. Riktpriset är Crafts eget ordinarie pris i landet tills Craft levererar sina rekommenderade priser. Butiker som blockerar automatisk läsning kringgås inte – de står under Butiker längst ner.
            </Info>
          </h1>
          <p className="mt-1 text-[14px] text-[#6E6E73]">Se vad samma produkt kostar hos olika återförsäljare och hur priserna förändras.{senast ? ` Senast läst ${datum(senast).replace(/\.$/, "")}.` : ""}</p>
        </div>
        <a href="/api/v1/craft/prisbevakning/excel" className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--club)] px-4 text-[13.5px] font-semibold text-white transition hover:opacity-90">
          <svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" className="h-[17px] w-[17px]"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" /></svg>
          Ladda ner Excel
        </a>
      </div>

      <div role="tablist" aria-label="Prisvyer" className="mt-5 flex gap-6 border-b border-[rgba(17,17,17,0.08)]">
        {(
          [
            ["nu", "Aktuella priser"],
            ["historik", "Prisutveckling"],
          ] as const
        ).map(([id, namn]) => (
          <button key={id} role="tab" aria-selected={flik === id} onClick={() => setFlik(id)} className={`-mb-px border-b-2 px-1 pb-2.5 text-[14px] font-semibold transition ${flik === id ? "border-[var(--club)] text-[#1D1D1F]" : "border-transparent text-[#6E6E73] hover:text-[#1D1D1F]"}`}>
            {namn}
          </button>
        ))}
      </div>

      <section aria-label="Filtrera prisbevakningen" className="mt-4 grid grid-cols-2 items-end gap-2.5 rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-3 sm:grid-cols-[1.3fr_1.3fr_1fr_1.2fr_auto]">
        <label className="col-span-2 grid gap-1 text-[12px] font-medium text-[#3A3A3C] sm:col-span-1">
          Sök produkt, artikelnr eller butik
          <input value={v.q} onChange={(e) => satt({ q: e.target.value })} type="search" placeholder="T.ex. Core Essence eller 1912451" className="h-9 rounded-lg border border-[rgba(17,17,17,0.12)] bg-white px-2.5 text-[13px] outline-none focus:ring-2 focus:ring-[var(--club)]" />
        </label>
        <Valj etikett="Produkt" value={v.produkt} onChange={(x) => satt({ produkt: x })}>
          <option value="">Alla produkter</option>
          {produkter.map(([k, namn]) => (
            <option key={k} value={k}>{namn}</option>
          ))}
        </Valj>
        <Valj etikett="Land" value={v.land} onChange={(x) => satt({ land: x, butik: "" })}>
          <option value="">Alla länder</option>
          {lander.map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
        </Valj>
        <Valj etikett="Återförsäljare" value={v.butik} onChange={(x) => satt({ butik: x })}>
          <option value="">Alla återförsäljare</option>
          {butikerIVal.map(([id, namn]) => (
            <option key={id} value={id}>{namn}</option>
          ))}
        </Valj>
        <button type="button" onClick={() => setV(START)} className="h-9 rounded-lg border border-[rgba(17,17,17,0.12)] bg-white px-3 text-[13px] text-[#3A3A3C] hover:border-[rgba(17,17,17,0.3)]">
          Rensa
        </button>
      </section>

      {flik === "nu" ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Kort accent rubrik="Aktuella priser" varde={String(urval.length)} not="Produkt × butik × land" />
            <Kort rubrik="Återförsäljare" varde={String(new Set(butiksrader.map((r) => r.butikId)).size)} not="Med träff i urvalet" />
            <Kort rubrik="Under riktpris" varde={String(underRikt)} not={`Av ${butiksrader.length} butikspriser`} />
            <Kort rubrik={v.produkt ? "Lägsta pris för artikeln" : "Lägsta listade pris"} varde={lagst ? kr(lagst.pris, lagst.valuta) : "–"} not={lagst ? `${lagst.butik}, ${lagst.landNamn}` : "I valt urval"} />
          </div>

          <div className="mt-3 rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-[19px] font-semibold tracking-[-0.02em]">Butikspriser</h2>
                <p className="text-[12.5px] text-[#6E6E73]">Samma artikel och färg. Länken leder till sidan där priset hittades.</p>
              </div>
              <Valj etikett="Sortera" value={v.sort} onChange={(x) => satt({ sort: x })}>
                <option value="pris">Lägsta pris först (i euro)</option>
                <option value="avvikelse">Mest under riktpris</option>
                <option value="ner">Största prissänkning</option>
                <option value="upp">Största prishöjning</option>
                <option value="namn">Produktnamn</option>
              </Valj>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-[13px]">
                <thead>
                  <tr className="bg-[#F7F7F5] text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">
                    <th className="px-2.5 py-2">Produkt</th>
                    <th className="px-2.5 py-2">Återförsäljare</th>
                    <th className="px-2.5 py-2">Land</th>
                    <th className="px-2.5 py-2 text-right">Pris</th>
                    <th className="px-2.5 py-2 text-right">Mot riktpris</th>
                    <th className="px-2.5 py-2 text-right">Sedan förra</th>
                    <th className="px-2.5 py-2">Lager</th>
                    <th className="px-2.5 py-2">Källa</th>
                  </tr>
                </thead>
                <tbody>
                  {visade.map((r) => (
                    <tr key={`${r.nyckel}|${r.butikId}|${r.land}`} className="border-b border-[rgba(17,17,17,0.06)] align-top hover:bg-[#FAFAF8]">
                      <td className="px-2.5 py-2">
                        <b className="font-semibold text-[#1D1D1F]">{r.produkt}</b>
                        <small className="block text-[11.5px] text-[#86868B]">{r.artikelnr}-{r.fargkod} · {r.kategori}</small>
                      </td>
                      <td className="px-2.5 py-2">
                        {r.butik}
                        {r.osaker ? <small className="block text-[11px] text-[#8A5300]">Osäker matchning</small> : null}
                      </td>
                      <td className="px-2.5 py-2">{r.landNamn}</td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                        <b className="font-semibold">{kr(r.pris, r.valuta)}</b>
                        {r.kampanj && r.ordinarie ? <small className="block text-[11px] text-[#86868B] line-through">{kr(r.ordinarie, r.valuta)}</small> : null}
                        {r.valuta !== "EUR" ? <small className="block text-[11px] text-[#86868B]">{eur(r.prisEur)}</small> : null}
                      </td>
                      <td className={`whitespace-nowrap px-2.5 py-2 text-right font-semibold tabular-nums ${r.egen ? "text-[#6E6E73]" : ton(r.avvikelse)}`}>{r.egen ? "Riktpris" : pct(r.avvikelse)}</td>
                      <td className={`whitespace-nowrap px-2.5 py-2 text-right tabular-nums ${tonAndring(r.forandring)}`}>{pct(r.forandring)}</td>
                      <td className="px-2.5 py-2">{r.iLager === null ? "–" : r.iLager ? "I lager" : "Slut"}</td>
                      <td className="px-2.5 py-2">
                        <a href={r.url} target="_blank" rel="noopener noreferrer" className="font-medium text-[#0B57D0] underline underline-offset-2">Öppna sidan</a>
                        <small className="block text-[11px] text-[#86868B]">{r.kalla} · {r.matchat}</small>
                      </td>
                    </tr>
                  ))}
                  {!visade.length ? (
                    <tr>
                      <td colSpan={8} className="px-2.5 py-6 text-center text-[#6E6E73]">{rader.length ? "Inga priser matchar. Prova att rensa filtren." : "Inga priser än – den första körningen har inte gjorts."}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center justify-between text-[12px] text-[#6E6E73]">
              <span>{sorterad.length ? `Visar ${sida * SIDA + 1}–${Math.min(sida * SIDA + SIDA, sorterad.length)} av ${sorterad.length} priser` : "0 priser"}</span>
              <span className="flex gap-1.5">
                <button disabled={sida === 0} onClick={() => satt({ sida: sida - 1 })} className="rounded-md border border-[rgba(17,17,17,0.12)] px-2.5 py-1 disabled:opacity-40">Föregående</button>
                <button disabled={sida >= sidor - 1} onClick={() => satt({ sida: sida + 1 })} className="rounded-md border border-[rgba(17,17,17,0.12)] px-2.5 py-1 disabled:opacity-40">Nästa</button>
              </span>
            </div>
          </div>
        </>
      ) : (
        <Historik rader={urval} period={period} setPeriod={setPeriod} grupp={grupp} setGrupp={setGrupp} korningar={korningar} />
      )}

      <details className="mt-3 rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-4 text-[13px]">
        <summary className="cursor-pointer font-semibold">Butiker ({butiker.length}){blockerade.length ? ` · ${blockerade.length} blockerade` : ""}</summary>
        <table className="mt-2 w-full text-[12.5px]">
          <tbody>
            {butiker.map((b) => (
              <tr key={`${b.land}|${b.doman}|${b.butik}`} className="border-b border-[rgba(17,17,17,0.06)]">
                <td className="py-1.5 pr-3">{b.land}</td>
                <td className="py-1.5 pr-3 font-medium">{b.butik}</td>
                <td className="py-1.5 pr-3 text-[#6E6E73]">{b.doman}</td>
                <td className={`py-1.5 pr-3 ${b.status === "Blockerad" ? "text-[#B3261E]" : ""}`}>{b.status}</td>
                <td className="py-1.5 text-[#6E6E73]">{b.metod}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** Prisutvecklingen: genomsnittlig förändring från periodens första pris, över tid och per land eller butik. */
function Historik({ rader, period, setPeriod, grupp, setGrupp, korningar }: { rader: Rad[]; period: string; setPeriod: (p: string) => void; grupp: "total" | "land" | "butik"; setGrupp: (g: "total" | "land" | "butik") => void; korningar: string[] }) {
  // Perioden räknas bakåt från den senaste körningen.
  const senaste = korningar.at(-1);
  const fran = senaste ? new Date(new Date(senaste).getTime() - PERIOD[period].dagar * 86_400_000).toISOString().slice(0, 10) : "";
  const datumen = korningar.filter((d) => d >= fran);
  const vid = (r: Rad, dag: string) => [...r.historik].reverse().find((h) => h.tid.slice(0, 10) <= dag)?.pris ?? null;
  const forandring = (r: Rad, dag: string) => {
    const start = r.historik.find((h) => h.tid.slice(0, 10) >= (datumen[0] ?? fran));
    const nu = vid(r, dag);
    return start && nu !== null ? (nu - start.pris) / start.pris : null;
  };
  const snitt = (lista: Rad[], dag: string) => {
    const x = lista.map((r) => forandring(r, dag)).filter((n): n is number => n !== null);
    return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null;
  };
  const sista = datumen.at(-1) ?? "";
  const butiksrader = rader.filter((r) => !r.egen);
  const andringar = butiksrader.map((r) => forandring(r, sista)).filter((n): n is number => n !== null);
  const delar = new Map<string, Rad[]>();
  for (const r of butiksrader) {
    const k = grupp === "land" ? r.landNamn : `${r.butik} · ${r.landNamn}`;
    delar.set(k, [...(delar.get(k) ?? []), r]);
  }
  const grupper = grupp === "total" ? [{ namn: "Totalt för urvalet", lista: butiksrader }] : [...delar].map(([namn, lista]) => ({ namn, lista }));
  const varden = grupper.map((g) => ({ ...g, v: snitt(g.lista, sista) })).sort((a, b) => (b.v ?? 0) - (a.v ?? 0));
  const max = Math.max(0.02, ...varden.map((g) => Math.abs(g.v ?? 0)));
  const serie = datumen.map((d) => ({ d, v: snitt(butiksrader, d) }));

  const knapp = (aktiv: boolean) => `rounded-lg px-2.5 py-1.5 text-[12px] font-medium ${aktiv ? "bg-white text-[#1D1D1F] shadow-[0_0_0_1px_rgba(17,17,17,0.12)]" : "text-[#6E6E73]"}`;
  return (
    <>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-3">
        <div>
          <span className="mb-1 block text-[11px] font-semibold text-[#6E6E73]">Period</span>
          <div className="flex gap-1 rounded-xl bg-[#F2F2F0] p-1">
            {Object.entries(PERIOD).map(([k, p]) => (
              <button key={k} aria-pressed={period === k} onClick={() => setPeriod(k)} className={knapp(period === k)}>{p.namn}</button>
            ))}
          </div>
        </div>
        <div>
          <span className="mb-1 block text-[11px] font-semibold text-[#6E6E73]">Jämförelse</span>
          <div className="flex gap-1 rounded-xl bg-[#F2F2F0] p-1">
            {(
              [
                ["total", "Totalt"],
                ["land", "Per land"],
                ["butik", "Per återförsäljare"],
              ] as const
            ).map(([k, n]) => (
              <button key={k} aria-pressed={grupp === k} onClick={() => setGrupp(k)} className={knapp(grupp === k)}>{n}</button>
            ))}
          </div>
        </div>
      </div>

      {datumen.length < 2 ? (
        <p className="mt-3 rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-5 text-[13.5px] text-[#6E6E73]">
          Prisutvecklingen byggs upp vecka för vecka: {korningar.length ? `första körningen gjordes ${datum(korningar[0])}, och jämförelsen syns efter nästa.` : "ingen körning har gjorts än."}
        </p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Kort accent rubrik="Snittförändring" varde={pct(snitt(butiksrader, sista))} not={PERIOD[period].namn} />
            <Kort rubrik="Priser som gått upp" varde={String(andringar.filter((x) => x > 0.0005).length)} not="Sedan periodens början" />
            <Kort rubrik="Priser som gått ner" varde={String(andringar.filter((x) => x < -0.0005).length)} not="Sedan periodens början" />
            <Kort rubrik="Jämförbara priser" varde={String(andringar.length)} not="Samma artikel, butik och land" />
          </div>
          <div className="mt-3 rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-4">
            <h2 className="text-[19px] font-semibold tracking-[-0.02em]">Så har priserna rört sig</h2>
            <p className="text-[12.5px] text-[#6E6E73]">Genomsnittlig förändring mot periodens början, per körning.</p>
            <div className="mt-4 flex h-[180px] items-center gap-2 border-y border-[rgba(17,17,17,0.06)]">
              {serie.map(({ d, v }) => {
                const h = Math.min(80, (Math.abs(v ?? 0) / max) * 80);
                return (
                  <div key={d} className="relative flex h-full flex-1 flex-col items-center" title={`${datum(d)} · ${pct(v)}`}>
                    <div className="relative h-full w-full max-w-[48px]">
                      <div className={`absolute left-0 right-0 rounded-[3px] ${(v ?? 0) < -0.0005 ? "bg-[#0B6B3A]/70" : (v ?? 0) > 0.0005 ? "bg-[#B3261E]/70" : "bg-[#C9C7C0]"}`} style={(v ?? 0) >= 0 ? { bottom: "50%", height: `${Math.max(2, h)}px` } : { top: "50%", height: `${Math.max(2, h)}px` }} />
                    </div>
                    <span className="absolute -bottom-5 text-[10.5px] text-[#86868B]">{datum(d)}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-3 rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-4">
            <h3 className="text-[16px] font-semibold">{grupp === "total" ? "Totalt för urvalet" : grupp === "land" ? "Prisförändring per land" : "Prisförändring per återförsäljare"}</h3>
            <div className="mt-2">
              {varden.map((g) => {
                const w = (Math.abs(g.v ?? 0) / max) * 50;
                return (
                  <div key={g.namn} className="grid grid-cols-[minmax(120px,220px)_1fr_64px] items-center gap-2.5 border-b border-[rgba(17,17,17,0.04)] py-1.5 text-[12.5px]">
                    <span>
                      <b className="font-medium">{g.namn}</b>
                      <small className="block text-[11px] text-[#86868B]">{g.lista.length} priser</small>
                    </span>
                    <span className="relative h-3.5 rounded-sm bg-[#F7F7F5] after:absolute after:left-1/2 after:top-0 after:h-full after:w-px after:bg-[#C9C7C0]">
                      <span className={`absolute top-0.5 h-2.5 rounded-sm ${(g.v ?? 0) < 0 ? "bg-[#0B6B3A]/70" : "bg-[#B3261E]/70"}`} style={{ width: `${w}%`, left: (g.v ?? 0) < 0 ? `${50 - w}%` : "50%" }} />
                    </span>
                    <span className={`text-right font-semibold tabular-nums ${tonAndring(g.v)}`}>{pct(g.v)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </>
  );
}
