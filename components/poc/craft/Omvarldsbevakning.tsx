"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Analys, Sokord, Traff } from "@/lib/omvarld/db";
import { MARKNADER, marknadsnamn } from "@/lib/omvarld/marknader";
import { Info } from "./Info";

/**
 * Crafts omvärldsbevakning, upplagd som en nyhetsöversikt: översikten per sökord, veckans analys och träffarna sorterade
 * på publiceringsdatum – med källa, datum, antal ord, en kort sammanfattning och utdraget där sökordet nämns. Sökorden
 * läggs till och tas bort här; ett nytt sökord söks av direkt.
 */

const SIDA = 40;
const PERIODER = [
  { id: "7", dagar: 7, namn: "7 dagar", lang: "Senaste veckan" },
  { id: "30", dagar: 30, namn: "30 dagar", lang: "Senaste 30 dagarna" },
  { id: "alla", dagar: 100_000, namn: "Allt", lang: "Hela perioden" },
];
const periodAv = (id: string) => PERIODER.find((p) => p.id === id) ?? PERIODER[1];
const TON: Record<Traff["ton"], { namn: string; klass: string }> = {
  positiv: { namn: "Positiv", klass: "bg-[#E7F3EC] text-[#0B6B3A]" },
  neutral: { namn: "Neutral", klass: "bg-[#F2F2F0] text-[#545458]" },
  negativ: { namn: "Negativ", klass: "bg-[#FBEAEA] text-[#B3261E]" },
};

const dagNamn = (d: string) => {
  const s = new Date(`${d}T12:00:00Z`).toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long", year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : "numeric", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const kort = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "UTC" }).replace(/\.$/, "");
const minus = (dagar: number) => new Date(Date.now() - dagar * 86_400_000).toISOString().slice(0, 10);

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

export function Omvarldsbevakning({ sokord, traffar, analyser, pagar, senast }: { sokord: Sokord[]; traffar: Traff[]; analyser: Analys[]; pagar: boolean; senast: string | null }) {
  const router = useRouter();
  const [period, setPeriod] = useState("30");
  const [valtSokord, setValtSokord] = useState("");
  const [marknad, setMarknad] = useState("");
  const [ton, setTon] = useState("");
  const [antal, setAntal] = useState(SIDA);

  // Medan en sökning pågår (t.ex. för ett nytt sökord) läses sidan om var tjugonde sekund, så att träffarna dyker upp.
  useEffect(() => {
    if (!pagar) return;
    const t = setInterval(() => router.refresh(), 20_000);
    return () => clearInterval(t);
  }, [pagar, router]);

  const urval = useMemo(() => {
    const fran = minus(periodAv(period).dagar);
    return traffar.filter((t) => t.datum >= fran && (!valtSokord || String(t.sokord) === valtSokord) && (!marknad || t.marknad === marknad) && (!ton || t.ton === ton));
  }, [traffar, period, valtSokord, marknad, ton]);

  const perDag = useMemo(() => {
    const m = new Map<string, Traff[]>();
    for (const t of urval.slice(0, antal)) m.set(t.datum, [...(m.get(t.datum) ?? []), t]);
    return [...m];
  }, [urval, antal]);

  const namnPa = new Map(sokord.map((s) => [s.id, s.sokord]));
  const visadeSokord = valtSokord ? sokord.filter((s) => String(s.id) === valtSokord) : sokord;
  const raknat = (lista: Traff[], t: Traff["ton"]) => lista.filter((x) => x.ton === t).length;
  const marknaderMedTraff = MARKNADER.filter((m) => traffar.some((t) => t.marknad === m.kod));

  return (
    <div className="nw-page">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#6E6E73]">Omvärldsbevakning · {MARKNADER.map((m) => m.namn).join(", ")}</p>
          <h1 className="mt-1 flex items-center gap-2 text-[30px] font-semibold tracking-[-0.035em] text-[#1D1D1F] sm:text-[38px]">
            Craft omvärldsbevakning
            <Info label="Om omvärldsbevakningen">
              En gång i veckan, natten mot måndag, söks webben av efter texter som nämner sökorden: nyheter, branschpress, pressmeddelanden, förbundens och klubbarnas sidor, tester och forum – i Sverige, Norge, Danmark, Tyskland och internationellt. Varje sida läses och kontrolleras innan den visas, och träffarna sorteras efter datumet de publicerades. Sammanfattningen, tonen och veckans analys skrivs av en språkmodell och bör läsas som en första orientering – länken leder alltid till källan.
            </Info>
          </h1>
          <p className="mt-1 text-[14px] text-[#6E6E73]">
            Var sökorden nämns på nätet: källa, datum och vad som sägs.{senast ? ` Senast sökt ${kort(senast.slice(0, 10))}.` : ""} Nästa sökning natten mot måndag.
          </p>
        </div>
        {pagar ? (
          <span className="inline-flex h-10 items-center gap-2 rounded-full bg-[#F2F2F0] px-4 text-[13px] font-semibold text-[#3A3A3C]" role="status">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--club)]" />
            Sökning pågår
          </span>
        ) : null}
      </div>

      <Sokorden sokord={sokord} onAndrat={() => router.refresh()} />

      <section aria-label="Filtrera omvärldsbevakningen" className="mt-3 grid grid-cols-2 items-end gap-2.5 rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-3 sm:grid-cols-[1.2fr_1fr_1fr_1fr]">
        <div className="col-span-2 sm:col-span-1">
          <span className="mb-1 block text-[12px] font-medium text-[#3A3A3C]">Period</span>
          <div className="flex gap-1 rounded-xl bg-[#F2F2F0] p-1">
            {PERIODER.map((p) => (
              <button key={p.id} type="button" aria-pressed={period === p.id} onClick={() => { setPeriod(p.id); setAntal(SIDA); }} className={`flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[12px] font-medium ${period === p.id ? "bg-white text-[#1D1D1F] shadow-[0_0_0_1px_rgba(17,17,17,0.12)]" : "text-[#6E6E73]"}`}>
                {p.namn}
              </button>
            ))}
          </div>
        </div>
        <Valj etikett="Sökord" value={valtSokord} onChange={(v) => { setValtSokord(v); setAntal(SIDA); }}>
          <option value="">Alla sökord</option>
          {sokord.map((s) => (
            <option key={s.id} value={String(s.id)}>{s.sokord}</option>
          ))}
        </Valj>
        <Valj etikett="Marknad" value={marknad} onChange={(v) => { setMarknad(v); setAntal(SIDA); }}>
          <option value="">Alla marknader</option>
          {marknaderMedTraff.map((m) => (
            <option key={m.kod} value={m.kod}>{m.namn}</option>
          ))}
        </Valj>
        <Valj etikett="Ton" value={ton} onChange={(v) => { setTon(v); setAntal(SIDA); }}>
          <option value="">Alla</option>
          <option value="positiv">Positiva</option>
          <option value="neutral">Neutrala</option>
          <option value="negativ">Negativa</option>
        </Valj>
      </section>

      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Kort accent rubrik="Omnämnanden" varde={String(urval.length)} not={periodAv(period).lang} />
        <Kort rubrik="Källor" varde={String(new Set(urval.map((t) => t.doman)).size)} not="Olika webbplatser" />
        <Kort rubrik="Positiva" varde={String(raknat(urval, "positiv"))} not={`${raknat(urval, "neutral")} neutrala`} />
        <Kort rubrik="Negativa" varde={String(raknat(urval, "negativ"))} not="Värda att läsa först" />
      </div>

      {sokord.length > 1 ? (
        <div className="mt-3 overflow-x-auto rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-4">
          <h2 className="text-[16px] font-semibold">Översikt per sökord</h2>
          <table className="mt-2 w-full min-w-[480px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#F7F7F5] text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">
                <th className="px-2.5 py-2">Sökord</th>
                <th className="px-2.5 py-2 text-right">Positiva</th>
                <th className="px-2.5 py-2 text-right">Neutrala</th>
                <th className="px-2.5 py-2 text-right">Negativa</th>
                <th className="px-2.5 py-2 text-right">Totalt</th>
              </tr>
            </thead>
            <tbody>
              {sokord.map((s) => {
                const lista = urval.filter((t) => t.sokord === s.id);
                return (
                  <tr key={s.id} className="border-b border-[rgba(17,17,17,0.06)]">
                    <td className="px-2.5 py-2 font-medium">{s.sokord}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{raknat(lista, "positiv") || ""}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{raknat(lista, "neutral") || ""}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{raknat(lista, "negativ") || ""}</td>
                    <td className="px-2.5 py-2 text-right font-semibold tabular-nums">{lista.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {visadeSokord.map((s) => {
        const a = analyser.find((x) => x.sokord === s.id);
        if (!a) return null;
        return (
          <section key={s.id} className="mt-3 rounded-2xl bg-[#F2F2F0] p-4">
            <h2 className="text-[16px] font-semibold">Veckans analys{sokord.length > 1 ? ` · ${s.sokord}` : ""}</h2>
            <p className="text-[12px] text-[#6E6E73]">
              {kort(a.fran)}–{kort(a.till)} · {a.antal} {a.antal === 1 ? "omnämnande" : "omnämnanden"}
            </p>
            <p className="mt-2 max-w-[78ch] text-[14px] leading-[1.6] text-[#1D1D1F]">{a.text}</p>
          </section>
        );
      })}

      <div className="mt-3 rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-4">
        <h2 className="text-[19px] font-semibold tracking-[-0.02em]">Träffar</h2>
        <p className="text-[12.5px] text-[#6E6E73]">Sorterade på publiceringsdatum. Rubriken leder till källan.</p>
        {perDag.map(([d, lista]) => (
          <div key={d} className="mt-4">
            <h3 className="border-b border-[rgba(17,17,17,0.08)] pb-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#6E6E73]">{dagNamn(d)}</h3>
            <ul>
              {lista.map((t) => (
                <li key={t.id} className="border-b border-[rgba(17,17,17,0.06)] py-3">
                  <a href={t.url} target="_blank" rel="noopener noreferrer" className="text-[15px] font-semibold leading-snug text-[#0B57D0] hover:underline">
                    {t.rubrik}
                  </a>
                  <p className="mt-0.5 text-[12px] text-[#6E6E73]">
                    <b className="font-semibold text-[#3A3A3C]">{t.kalla}</b> · {marknadsnamn(t.marknad)} · {kort(t.datum)}
                    {t.datumOsakert ? " (hittad)" : ""}
                    {t.ord ? ` · ${t.ord.toLocaleString("sv-SE")} ord` : ""}
                  </p>
                  {t.sammanfattning ? <p className="mt-1.5 max-w-[78ch] text-[13.5px] leading-[1.55] text-[#1D1D1F]">{t.sammanfattning}</p> : null}
                  {t.utdrag ? <p className="mt-1 line-clamp-2 max-w-[78ch] text-[12.5px] italic leading-[1.5] text-[#6E6E73]">{t.utdrag}</p> : null}
                  <p className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                    <span className={`rounded-full px-2 py-0.5 ${TON[t.ton].klass}`}>{TON[t.ton].namn}</span>
                    {t.amne ? <span className="rounded-full bg-[#F2F2F0] px-2 py-0.5 text-[#545458]">{t.amne}</span> : null}
                    {sokord.length > 1 ? <span className="rounded-full px-2 py-0.5 text-[#545458] shadow-[inset_0_0_0_1px_rgba(17,17,17,0.12)]">{namnPa.get(t.sokord)}</span> : null}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!urval.length ? (
          <p className="py-6 text-center text-[13.5px] text-[#6E6E73]">
            {traffar.length ? "Inga träffar i urvalet. Prova en längre period eller rensa filtren." : pagar ? "Den första sökningen pågår – träffarna dyker upp här om några minuter." : "Inga träffar än – den första sökningen har inte gjorts."}
          </p>
        ) : null}
        {urval.length > antal ? (
          <div className="mt-3 flex items-center justify-between text-[12px] text-[#6E6E73]">
            <span>Visar {antal} av {urval.length}</span>
            <button type="button" onClick={() => setAntal((n) => n + SIDA)} className="rounded-md border border-[rgba(17,17,17,0.12)] px-2.5 py-1 text-[#3A3A3C]">
              Visa fler
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Sökorden som bevakas: ta bort med krysset, lägg till nya. Ett nytt sökord söks av direkt, två veckor bakåt. */
function Sokorden({ sokord, onAndrat }: { sokord: Sokord[]; onAndrat: () => void }) {
  const [nytt, setNytt] = useState("");
  const [avgransning, setAvgransning] = useState("");
  const [besked, setBesked] = useState<{ text: string; fel?: boolean } | null>(null);
  const [skickar, setSkickar] = useState(false);

  const laggTill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nytt.trim() || skickar) return;
    setSkickar(true);
    setBesked(null);
    try {
      const r = await fetch("/api/v1/craft/omvarld/sokord", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sokord: nytt, avgransning }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; sokord?: Sokord; soker?: boolean };
      if (!r.ok || !j.sokord) {
        setBesked({ text: j.error ?? "Sökordet kunde inte läggas till.", fel: true });
        return;
      }
      setNytt("");
      setAvgransning("");
      setBesked({ text: j.soker ? `${j.sokord.sokord} söks av nu, två veckor bakåt – träffarna dyker upp om några minuter.` : `${j.sokord.sokord} är tillagt och söks av natten mot måndag.` });
      onAndrat();
    } finally {
      setSkickar(false);
    }
  };

  const taBort = async (s: Sokord) => {
    if (!window.confirm(`Sluta bevaka ${s.sokord}? Sökordets träffar tas också bort.`)) return;
    const r = await fetch(`/api/v1/craft/omvarld/sokord?id=${s.id}`, { method: "DELETE" });
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      setBesked({ text: j.error ?? "Sökordet kunde inte tas bort.", fel: true });
      return;
    }
    setBesked(null);
    onAndrat();
  };

  return (
    <section aria-label="Sökord" className="mt-5 rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] font-medium text-[#3A3A3C]">Sökord</span>
        {sokord.map((s) => (
          <span key={s.id} title={s.avgransning || undefined} className="inline-flex h-8 items-center gap-1 rounded-full bg-[#F2F2F0] pl-3 pr-1 text-[13px] font-semibold text-[#1D1D1F]">
            {s.sokord}
            <button type="button" onClick={() => taBort(s)} aria-label={`Sluta bevaka ${s.sokord}`} className="grid h-6 w-6 place-items-center rounded-full text-[#6E6E73] hover:bg-white hover:text-[#1D1D1F]">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </span>
        ))}
        {!sokord.length ? <span className="text-[13px] text-[#6E6E73]">Inga sökord – lägg till ett för att börja bevaka.</span> : null}
      </div>
      <form onSubmit={laggTill} className="mt-2.5 grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
        <input value={nytt} onChange={(e) => setNytt(e.target.value)} maxLength={60} placeholder="Nytt sökord, t.ex. Swix" aria-label="Nytt sökord" className="h-9 rounded-lg border border-[rgba(17,17,17,0.12)] bg-white px-2.5 text-[13px] outline-none focus:ring-2 focus:ring-[var(--club)]" />
        <input value={avgransning} onChange={(e) => setAvgransning(e.target.value)} maxLength={200} placeholder="Vad avses? T.ex. skidvalla, inte stavar (valfritt)" aria-label="Vad sökordet avser" className="h-9 rounded-lg border border-[rgba(17,17,17,0.12)] bg-white px-2.5 text-[13px] outline-none focus:ring-2 focus:ring-[var(--club)]" />
        <button type="submit" disabled={!nytt.trim() || skickar} className="h-9 rounded-lg bg-[var(--club)] px-4 text-[13px] font-semibold text-white transition hover:opacity-90 disabled:opacity-40">
          {skickar ? "Lägger till…" : "Lägg till"}
        </button>
      </form>
      {besked ? <p className={`mt-2 text-[12.5px] ${besked.fel ? "text-[#B3261E]" : "text-[#3A3A3C]"}`} role="status">{besked.text}</p> : null}
    </section>
  );
}
