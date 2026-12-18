"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Analys, Sokord, Traff } from "@/lib/omvarld/db";
import { MARKNADER, marknadsnamn } from "@/lib/omvarld/marknader";
import { Tal } from "@/components/newwave/craft/mall";
import { Kryss, Ruta } from "@/components/newwave/mall/Ruta";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { ValPill } from "./OrderControls";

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
  positiv: { namn: "Positiv", klass: "m-gron" },
  neutral: { namn: "Neutral", klass: "m-gra" },
  negativ: { namn: "Negativ", klass: "m-rod" },
};
/** Sammanfattningen, tonen och analysen skrivs av en språkmodell: märket säger det. */
const AI = () => (
  <span className="m-marke m-lila" title="Skrivet av en språkmodell. Länken leder alltid till källan.">
    AI
  </span>
);

const dagNamn = (d: string) => {
  const s = new Date(`${d}T12:00:00Z`).toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long", year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : "numeric", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const kort = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "UTC" }).replace(/\.$/, "");
const minus = (dagar: number) => new Date(Date.now() - dagar * 86_400_000).toISOString().slice(0, 10);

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

  const valt = (f: (v: string) => void) => (v: string) => {
    f(v);
    setAntal(SIDA);
  };

  return (
    <div className="m-sida">
      <Sidhuvud oga="Bevakning" titel="Omvärldsbevakning">
        {pagar ? (
          <span className="m-marke m-bla gap-2" role="status">
            <span className="m-prick" />
            Sökning pågår
          </span>
        ) : null}
        <Ruta knapp={{ label: `Sökord${sokord.length ? ` · ${sokord.length}` : ""}` }} titel="Sökord">
          <Sokorden sokord={sokord} onAndrat={() => router.refresh()} />
        </Ruta>
      </Sidhuvud>

      <section aria-label="Filtrera omvärldsbevakningen" className="m-verktyg">
        <div className="m-filter" role="group" aria-label="Period">
          {PERIODER.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={period === p.id}
              onClick={() => {
                setPeriod(p.id);
                setAntal(SIDA);
              }}
            >
              {p.namn}
            </button>
          ))}
        </div>
        <ValPill label="Sökord" value={valtSokord} onChange={valt(setValtSokord)} className="w-[calc(50%-4px)] sm:w-[180px]">
          <option value="">Alla sökord</option>
          {sokord.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.sokord}
            </option>
          ))}
        </ValPill>
        <ValPill label="Marknad" value={marknad} onChange={valt(setMarknad)} className="w-[calc(50%-4px)] sm:w-[180px]">
          <option value="">Alla marknader</option>
          {marknaderMedTraff.map((m) => (
            <option key={m.kod} value={m.kod}>
              {m.namn}
            </option>
          ))}
        </ValPill>
        <ValPill label="Ton" value={ton} onChange={valt(setTon)} className="w-[calc(50%-4px)] sm:w-[160px]">
          <option value="">Alla toner</option>
          <option value="positiv">Positiva</option>
          <option value="neutral">Neutrala</option>
          <option value="negativ">Negativa</option>
        </ValPill>
        {senast ? <p className="m-dam lg:ml-auto">Senast sökt {kort(senast.slice(0, 10))} · nästa natten mot måndag</p> : null}
      </section>

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
        <Tal oga="Träffar" i={0}>
          {urval.length}
        </Tal>
        <Tal oga="Källor" i={1}>
          {new Set(urval.map((t) => t.doman)).size}
        </Tal>
        <Tal oga="Positiva" under={`${raknat(urval, "neutral")} neutrala`} i={2}>
          {raknat(urval, "positiv")}
        </Tal>
        <Tal oga="Negativa" i={3}>
          <span className={raknat(urval, "negativ") ? "text-[var(--m-danger)]" : ""}>{raknat(urval, "negativ")}</span>
        </Tal>
      </div>

      {sokord.length > 1 ? (
        <section className="m-kort m-lista overflow-x-auto">
          <div className="m-list-huvud">
            <h2 className="m-rubrik2">Per sökord</h2>
          </div>
          <table className="m-tabell min-w-[480px]">
            <thead>
              <tr>
                <th>Sökord</th>
                <th className="text-right">Positiva</th>
                <th className="text-right">Neutrala</th>
                <th className="text-right">Negativa</th>
                <th className="text-right">Totalt</th>
              </tr>
            </thead>
            <tbody>
              {sokord.map((s) => {
                const lista = urval.filter((t) => t.sokord === s.id);
                return (
                  <tr key={s.id}>
                    <td className="font-semibold">{s.sokord}</td>
                    <td className="m-num text-right">{raknat(lista, "positiv") || ""}</td>
                    <td className="m-num text-right">{raknat(lista, "neutral") || ""}</td>
                    <td className="m-num text-right">{raknat(lista, "negativ") || ""}</td>
                    <td className="m-num text-right font-semibold">{lista.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : null}

      {visadeSokord.map((s) => {
        const a = analyser.find((x) => x.sokord === s.id);
        if (!a) return null;
        return (
          <section key={s.id} className="m-kort grid gap-2 p-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="m-rubrik2">Veckans analys{sokord.length > 1 ? ` · ${s.sokord}` : ""}</h2>
              <AI />
            </div>
            <p className="m-oga-utan">
              {kort(a.fran)}–{kort(a.till)} · {a.antal} {a.antal === 1 ? "omnämnande" : "omnämnanden"}
            </p>
            <p className="max-w-[78ch] text-[15px] leading-[1.6]">{a.text}</p>
          </section>
        );
      })}

      <section className="m-kort m-lista">
        <div className="m-list-huvud">
          <div className="flex items-center gap-2.5">
            <h2 className="m-rubrik2">Träffar</h2>
            {urval.length ? <AI /> : null}
          </div>
        </div>
        {perDag.map(([d, lista]) => (
          <div key={d}>
            <h3 className="m-rad m-th flex items-center bg-[var(--m-falt)]">{dagNamn(d)}</h3>
            <ul>
              {lista.map((t) => (
                <li key={t.id} className="m-rad block py-4">
                  <a href={t.url} target="_blank" rel="noopener noreferrer" className="text-[16px] font-bold leading-snug tracking-[-0.01em] text-[var(--m-ink)] underline-offset-4 hover:underline">
                    {t.rubrik}
                  </a>
                  <p className="m-dam mt-1">
                    <b className="font-semibold text-[var(--m-ink)]">{t.kalla}</b> · {marknadsnamn(t.marknad)} · {kort(t.datum)}
                    {t.datumOsakert ? " (hittad)" : ""}
                    {t.ord ? ` · ${t.ord.toLocaleString("sv-SE")} ord` : ""}
                  </p>
                  {t.sammanfattning ? <p className="mt-2 max-w-[78ch] text-[14px] leading-[1.55]">{t.sammanfattning}</p> : null}
                  {t.utdrag ? <p className="m-dam mt-1 line-clamp-2 max-w-[78ch] italic">{t.utdrag}</p> : null}
                  <p className="mt-2.5 flex flex-wrap gap-1.5">
                    <span className={`m-marke ${TON[t.ton].klass}`}>{TON[t.ton].namn}</span>
                    {t.amne ? <span className="m-marke">{t.amne}</span> : null}
                    {sokord.length > 1 ? <span className="m-marke bg-transparent shadow-[inset_0_0_0_1px_var(--m-line-2)]">{namnPa.get(t.sokord)}</span> : null}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!urval.length ? <p className="m-tomt">{traffar.length ? "Inga träffar i urvalet." : pagar ? "Den första sökningen pågår." : "Inga träffar än."}</p> : null}
        {urval.length > antal ? (
          <div className="flex items-center justify-between gap-3 border-t border-[var(--m-line)] px-6 py-4">
            <span className="m-dam">
              Visar {antal} av {urval.length}
            </span>
            <button type="button" onClick={() => setAntal((n) => n + SIDA)} className="m-knapp-tyst m-liten">
              Visa fler
            </button>
          </div>
        ) : null}
      </section>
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
    <section aria-label="Sökord" className="grid gap-6">
      {sokord.length ? (
        <ul className="grid">
          {sokord.map((s) => (
            <li key={s.id} className="flex min-h-[56px] items-center gap-3 border-t border-[var(--m-line)] first:border-t-0">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{s.sokord}</span>
                {s.avgransning ? <span className="m-dam block truncate">{s.avgransning}</span> : null}
              </span>
              <button type="button" onClick={() => taBort(s)} aria-label={`Sluta bevaka ${s.sokord}`} className="m-rund m-kryss">
                <Kryss />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-dam">Inga sökord.</p>
      )}
      <form onSubmit={laggTill} className="grid gap-4 border-t border-[var(--m-line)] pt-5">
        <div className="m-falt">
          <label htmlFor="omvarld-sokord">Nytt sökord</label>
          <input id="omvarld-sokord" value={nytt} onChange={(e) => setNytt(e.target.value)} maxLength={60} placeholder="T.ex. Swix" />
        </div>
        <div className="m-falt">
          <label htmlFor="omvarld-avgransning">Vad avses? (valfritt)</label>
          <input id="omvarld-avgransning" value={avgransning} onChange={(e) => setAvgransning(e.target.value)} maxLength={200} placeholder="T.ex. skidvalla, inte stavar" />
        </div>
        <button type="submit" disabled={!nytt.trim() || skickar} className="m-knapp m-bred">
          {skickar ? "Lägger till…" : "Lägg till"}
        </button>
      </form>
      {besked ? (
        <p className={besked.fel ? "m-fel" : "m-dam"} role="status">
          {besked.text}
        </p>
      ) : null}
    </section>
  );
}
