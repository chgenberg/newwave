import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Larm } from "@/components/koppling/Larm";
import { Kurva } from "@/components/newwave/mall/Kurva";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Andring, belopp, dag, Flikar, flikens, kr, OVERSIKT, Pil, st, tal, Talkort } from "@/components/oversikt/delar";
import { ExcelFiler } from "@/components/oversikt/ExcelFiler";
import { Siffrorna } from "@/components/oversikt/Siffrorna";
import { Urval } from "@/components/oversikt/Urval";
import { SER_ORDRAR } from "@/lib/b2b/insyn";
import { antalPerLage } from "@/lib/b2b/order";
import { andelIhopparat, datastatus } from "@/lib/forsaljning/status";
import { KALLA_NAMN, KALLOR } from "@/lib/forsaljning/rader";
import { far } from "@/lib/konto/atkomst";
import { har } from "@/lib/konto/session";
import { dashboard, type DashFilter } from "@/lib/oversikt/dashboard";
import type { Fraga } from "@/lib/oversikt/filter";
import { KATEGORI_NAMN } from "@/lib/oversikt/kategori";
import { mojligheter, SLAG, type Slag, SLAG_NAMN } from "@/lib/oversikt/mojligheter";
import { PERIOD_NAMN, periodText } from "@/lib/oversikt/period";
import { shopOversikt } from "@/lib/oversikt/shoppar";
import { excelfil, oversiktssida } from "@/lib/oversikt/sida";
import { listaRegister } from "@/lib/register/klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Översikt · Next Wave" };

/** Översikten (krav 13): försäljningen över tid ur alla källor, det som väntar, de mest beställda artiklarna och klubbarna. */
export default async function Oversikt({ searchParams }: { searchParams: Promise<Fraga> }) {
  const sida = await oversiktssida(searchParams, OVERSIKT);
  const { rapport: r, filter, urval, med } = sida;
  const { vem, bolag, eget } = r;
  const f = filter;
  const [d, shoppar, register, ordrar, status] = await Promise.all([
    dashboard(urval),
    eget ? shopOversikt({ bolag: bolag.id, limit: 1 }) : null,
    eget && far(vem, "register") ? listaRegister({ bolag: bolag.id, limit: 1 }).catch(() => null) : null,
    eget && far(vem, "godkanna") ? antalPerLage(bolag.id) : null,
    datastatus(bolag.id),
  ]);

  const vantar = [
    { href: "/newwave/craft/bestallningar?status=att_godkanna", namn: "Beställningar", rad: "Att godkänna", n: ordrar?.att_godkanna ?? 0 },
    { href: `${OVERSIKT}/shoppar?lage=%C3%A5tg%C3%A4rd`, namn: "Kräver åtgärd", rad: "Produkter som New Wave sagt nej till eller som har ändrats", n: shoppar?.perLage["åtgärd"] ?? 0 },
    { href: `${OVERSIKT}/shoppar?lage=godk%C3%A4nd`, namn: "Godkända", rad: "Väntar på uppladdning till New Wave", n: shoppar?.perLage["godkänd"] ?? 0 },
    { href: "/newwave/craft/register?status=andrad", namn: "Ändrade klubbar", rad: "Klubbregistret", n: register?.perStatus.andrad ?? 0 },
    ...(far(vem, "anvandare") && eget && status.rader ? [{ href: `${OVERSIKT}/inlasning`, namn: "Inläst data", rad: "Rader som inte gick att para ihop", n: status.rader - status.parade }] : []),
  ].filter((v) => v.n > 0);
  const idag = new Date().toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Stockholm" });
  const ord = ["Inget", "En sak", "Två saker", "Tre saker", "Fyra saker", "Fem saker"];
  const matt = bolag.belopp ? "forsaljning" : "antal";
  const rubriken = bolag.belopp ? "Försäljning exkl. moms" : "Sålda artiklar";
  const periodNamn = f.period === "egen" ? periodText(urval.period) : PERIOD_NAMN[f.period].toLowerCase();
  const fil = (vad: string) => excelfil(sida, vad);

  return (
    <div className="m-sida">
      <Sidhuvud oga={eget ? idag.charAt(0).toUpperCase() + idag.slice(1) : "Översikt"} titel={!eget ? bolag.namn : vantar.length ? <>{ord[vantar.length]} <em>väntar på er.</em></> : <>Allt är <em>i ordning.</em></>}>
        <ExcelFiler
          filer={[
            { namn: "Översikten", href: fil("oversikt") },
            { namn: "Klubbarna med nyckeltal", href: fil("klubbar") },
            { namn: "Alla artiklar", href: fil("artiklar") },
            { namn: "Möjligheterna", href: fil("mojligheter") },
            { namn: "Alla klubbars produkter", href: fil("produkter") },
            ...(eget && har(vem, SER_ORDRAR) ? [{ namn: "Beställningarna", href: "/api/v1/b2b/ordrar/excel" }] : []),
          ]}
        />
      </Sidhuvud>

      <Flikar aktiv="oversikt" filter={filter} rapport={r} />
      {eget ? <Larm bolag={bolag.id} /> : null}
      <Urval sida={OVERSIKT} filter={filter} rapport={r} klubbar={sida.klubbar} artikel={sida.artikel} falt={["bolag", "datum", "kalla", "klubb", "artikel"]} />

      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-[14px]">
          <section className="m-stor m-upp flex min-h-[318px] flex-col overflow-hidden px-7 pt-7">
            <div className="flex items-start justify-between gap-4">
              <p className="m-oga">
                {rubriken} · {periodNamn}
              </p>
              <Siffrorna d={d} belopp={bolag.belopp} titel={rubriken} />
            </div>
            <p className="m-varde mt-3.5">
              {tal(Math.round(d.nu[matt] ?? 0))}
              <small className="ml-2 text-[22px] font-bold tracking-[-0.02em] text-[var(--m-stor-dam)]">{bolag.belopp ? "kr" : "st"}</small>
            </p>
            <div className="mt-3 flex min-h-[26px] flex-wrap items-center gap-x-3 gap-y-1">
              <Andring nu={d.nu[matt]} fore={d.fore[matt]} mork />
              {bolag.belopp && d.nu.utanPris ? <span className="m-dam">{st(d.nu.utanPris)} utan pris ingår inte</span> : null}
            </div>
            <div className="-mx-7 mt-auto">
              <Kurva serie={d.serie.map((s) => ({ fran: s.fran, varde: s[matt] ?? 0 }))} enhet={bolag.belopp ? "kr" : "st"} steg={d.steg} innan={d.serieFore.map((s) => s[matt] ?? 0)} />
            </div>
          </section>
          <div className="grid grid-cols-2 gap-[14px]">
            <Talkort i={1} namn="Ordrar" varde={tal(d.nu.ordrar)} nu={d.nu.ordrar} fore={d.fore.ordrar} />
            {bolag.belopp ? <Talkort i={2} namn="Snittorder" varde={kr(d.nu.snittorder ?? 0)} nu={d.nu.snittorder} fore={d.fore.snittorder} /> : <Talkort i={2} namn="Klubbar med ordrar" varde={tal(d.nu.klubbarMedOrder)} nu={d.nu.klubbarMedOrder} fore={d.fore.klubbarMedOrder} />}
            <Talkort i={3} namn="Klubbar med shop" varde={tal(d.shop.klubbar)} />
            <Talkort i={4} namn="Publicerade artiklar" varde={tal(d.shop.publicerade)} under={d.shop.vantar ? <p className="m-dam">{tal(d.shop.vantar)} väntar på uppladdning</p> : null} />
          </div>
        </div>

        <div className="grid content-start gap-[14px]">
          {eget ? (
            <Kort rubrik="Väntar på er" slut={vantar.length ? <span className="m-antal">{vantar.length}</span> : null}>
              {vantar.length ? (
                <ul>
                  {vantar.map((v) => (
                    <li key={v.href}>
                      <Link href={v.href} className="m-rad m-rad-klick grid-cols-[8px_minmax(0,1fr)_auto_36px]">
                        <span className="m-prick" aria-hidden />
                        <span className="min-w-0">
                          <span className="block font-semibold">{v.namn}</span>
                          <span className="m-dam block truncate">{v.rad}</span>
                        </span>
                        <span className="m-tal text-[20px]">{tal(v.n)}</span>
                        <span className="m-rund">
                          <Pil />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-tomt">Inget väntar på er.</p>
              )}
            </Kort>
          ) : null}
          <Kort rubrik="Källor">
            <ul>
              {KALLOR.filter((k) => !f.kalla || f.kalla === k).map((k) => (
                <li key={k}>
                  <Link href={med(OVERSIKT, { kalla: f.kalla ? undefined : k })} scroll={false} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                    <span className="min-w-0">
                      <span className="block font-semibold">{KALLA_NAMN[k]}</span>
                      <span className="m-dam block">
                        {tal(d.perKalla[k].ordrar)} {d.perKalla[k].ordrar === 1 ? "order" : "ordrar"}
                        {k === "inlast" && status.senast ? ` · uppdaterad ${dag(status.senast)}, ${andelIhopparat(status)} % ihopparat` : ""}
                      </span>
                    </span>
                    <span className="font-semibold">{bolag.belopp ? kr(d.perKalla[k].forsaljning ?? 0) : st(d.perKalla[k].antal)}</span>
                    <span className="m-rund">{f.kalla ? <Kryss /> : <Pil />}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Kort>
        </div>
      </div>

      <div className="grid gap-[14px] lg:grid-cols-2">
        <Kort rubrik="Mest beställt" slut={<Alla href={med(flikens("artiklar"))} n={d.produkter.filter((p) => p.antal).length} />}>
          {d.nu.antal ? (
            <ul>
              {d.produkter
                .filter((p) => p.antal > 0)
                .slice(0, 6)
                .map((p) => (
                  <li key={p.sku}>
                    <Link href={med(OVERSIKT, { artikel: p.sku })} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{p.titel}</span>
                        <span className="m-dam block truncate">
                          {KATEGORI_NAMN[p.kategori]} · {p.sku}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block font-semibold">{st(p.antal)}</span>
                        {p.forsaljning !== null ? <span className="m-dam">{belopp(p)}</span> : null}
                      </span>
                      <span className="m-rund">
                        <Pil />
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="m-tomt">Inga ordrar under perioden.</p>
          )}
        </Kort>
        <Kort rubrik="Klubbarna som säljer mest" slut={<Alla href={med(flikens("klubbar"))} n={d.nu.klubbarMedOrder} />}>
          {d.nu.antal ? (
            <ul>
              {d.klubbar
                .filter((k) => k.antal > 0)
                .slice(0, 6)
                .map((k) => (
                  <li key={k.clubId}>
                    <Link href={med(`${OVERSIKT}/klubb/${k.clubId}`, { klubb: undefined })} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{k.namn}</span>
                        <span className="m-dam">
                          {tal(k.ordrar)} {k.ordrar === 1 ? "order" : "ordrar"}
                        </span>
                      </span>
                      <span className="font-semibold">{k.forsaljning !== null ? belopp(k) : st(k.antal)}</span>
                      <span className="m-rund">
                        <Pil />
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="m-tomt">Inga ordrar under perioden.</p>
          )}
        </Kort>
      </div>
      {/* Räknas på ett helt år och får komma efteråt, så att siffrorna ovanför inte väntar på dem. */}
      <Suspense>
        <Mojligheter urval={urval} href={(slag) => med(flikens("mojligheter"), {}, { slag })} />
      </Suspense>
    </div>
  );
}

async function Mojligheter({ urval, href }: { urval: DashFilter; href: (slag: Slag) => string }) {
  const chanser = await mojligheter(urval);
  const antal = SLAG.map((s) => ({ slag: s, n: chanser.filter((c) => c.slag === s).length })).filter((s) => s.n);
  if (!antal.length) return null;
  return (
    <Kort rubrik="Möjligheter">
      <ul>
        {antal.map((s) => (
          <li key={s.slag}>
            <Link href={href(s.slag)} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
              <span className="font-semibold">{SLAG_NAMN[s.slag]}</span>
              <span className="m-tal text-[20px]">{tal(s.n)}</span>
              <span className="m-rund">
                <Pil />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Kort>
  );
}

const Kryss = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

const Alla = ({ href, n }: { href: string; n: number }) =>
  n > 6 ? (
    <Link href={href} className="m-lank">
      Alla {tal(n)}
    </Link>
  ) : null;
