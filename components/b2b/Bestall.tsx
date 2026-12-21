"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { beloppen, kr, PRIS_SAKNAS } from "@/lib/b2b/belopp";
import { type LeveransFel, leveransFel } from "@/lib/b2b/leverans";
import type { B2bOrder, Leverans, SortimentRad } from "@/lib/b2b/order";
import { KATEGORI_NAMN } from "@/lib/oversikt/kategori";
import { sparaBestallning } from "./actions";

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
 * Beställningen (krav 11.2–11.3, 15.2–15.3): klubbens godkända sortiment med antal per storlek, och sammanställningen
 * med priser, minsta antal, lager och villkor före bekräftelsen. Servern räknar om allt när ordern sparas.
 */
export function Bestall({ klubb, sortiment, villkor, utkast, sida, ordrarBas }: { klubb: { id: string; namn: string }; sortiment: SortimentRad[]; villkor: string; utkast?: B2bOrder; sida: string; ordrarBas: string }) {
  const router = useRouter();
  const [antal, setAntal] = useState<Record<string, number>>(() => Object.fromEntries((utkast?.rader ?? []).map((r) => [nyckel(r.clubProductId, r.size ?? "One size"), r.qty])));
  const [leverans, setLeverans] = useState<Partial<Leverans>>(utkast?.leverans ?? {});
  const [referens, setReferens] = useState(utkast?.referens ?? "");
  const [notering, setNotering] = useState(utkast?.notering ?? "");
  const [fel, setFel] = useState<string | null>(null);
  /** Fälten kontrolleras när ordern bekräftas, och sedan medan de rättas. */
  const [provad, setProvad] = useState(false);
  /** Utkastet som sparades även om bekräftelsen fick nej: nästa försök fortsätter på det. */
  const [sparadId, setSparadId] = useState(utkast?.id);
  const levFel: LeveransFel = provad ? leveransFel(leverans) : {};
  const [vantar, start] = useTransition();

  const sam = useMemo(() => {
    const per = sortiment.map((p) => {
      const st = p.storlekar.reduce((s, x) => s + (antal[nyckel(p.clubProductId, x.size)] ?? 0), 0);
      return { p, antal: st, summa: p.pris === null ? null : p.pris * st, underMin: st > 0 && st < p.minQty };
    });
    const valda = per.filter((x) => x.antal > 0);
    const netto = valda.reduce((s, x) => s + (x.summa ?? 0), 0);
    return { valda, netto, moms: netto * MOMS, prisSaknas: valda.some((x) => x.summa === null), underMin: valda.filter((x) => x.underMin), styck: valda.reduce((s, x) => s + x.antal, 0) };
  }, [antal, sortiment]);

  const rader = () =>
    Object.entries(antal)
      .filter(([, q]) => q > 0)
      .map(([k, qty]) => {
        const [clubProductId, size] = k.split("\n");
        return { clubProductId, size, qty };
      });

  const skicka = (bekrafta: boolean) => {
    setFel(null);
    if (bekrafta) {
      setProvad(true);
      const forsta = LEVERANSFALT.find(([k]) => leveransFel(leverans)[k]);
      if (forsta) return document.getElementById(`lev-${forsta[0]}`)?.focus();
    }
    start(async () => {
      const r = await sparaBestallning({ id: sparadId, clubId: klubb.id, rader: rader(), leverans, referens, notering, bekrafta, sida });
      if ("fel" in r) {
        if (r.id) setSparadId(r.id);
        return setFel(r.fel);
      }
      router.push(`${ordrarBas}/${r.id}`);
    });
  };
  const belopp = beloppen(sam.netto, sam.moms, sam.prisSaknas);

  return (
    <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="grid gap-[14px]">
        {sortiment.length ? (
          sortiment.map((p) => (
            <section key={p.clubProductId} className="m-kort grid gap-4 p-5 sm:grid-cols-[96px_minmax(0,1fr)]">
              <div className="m-bild h-24 w-24">
                {/* eslint-disable-next-line @next/next/no-img-element -- mockuperna ritas av sajten själv */}
                {p.mockupUrl ? <img src={p.mockupUrl} alt="" loading="lazy" /> : null}
              </div>
              <div className="grid min-w-0 gap-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <h3 className="m-rubrik2 truncate">{p.title}</h3>
                    <p className="m-dam">
                      {p.designName} · {KATEGORI_NAMN[p.kategori]}
                    </p>
                  </div>
                  <p className="text-right">
                    <span className="block font-semibold">{p.pris === null ? PRIS_SAKNAS : `${kr(p.pris)} / st`}</span>
                    <span className="m-dam">minst {p.minQty} st · exkl. moms</span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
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
                          onChange={(e) => setAntal((a) => ({ ...a, [k]: Math.max(0, Math.min(100000, Math.floor(Number(e.target.value) || 0))) }))}
                          className="w-full bg-transparent text-[16px] font-semibold tabular-nums outline-none"
                        />
                      </label>
                    );
                  })}
                </div>
                {sam.underMin.some((x) => x.p.clubProductId === p.clubProductId) ? <p className="m-fel">Minst {p.minQty} st av den här produkten.</p> : null}
              </div>
            </section>
          ))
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
                      {x.antal} st{x.underMin ? ` · minst ${x.p.minQty}` : ""}
                    </span>
                  </span>
                  <span className="font-semibold">{x.summa === null ? "–" : kr(x.summa)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-tomt">Ange antal per storlek.</p>
          )}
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
        </section>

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
          <p className="m-dam text-[12.5px] leading-[1.5]">{villkor}</p>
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
    </div>
  );
}
