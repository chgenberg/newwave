import type { Metadata } from "next";
import Link from "next/link";
import { Larm } from "@/components/koppling/Larm";
import { Kurva } from "@/components/newwave/mall/Kurva";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { antalPerLage } from "@/lib/b2b/order";
import { behorigPersonal, far } from "@/lib/konto/atkomst";
import { dashboard, forandring } from "@/lib/oversikt/dashboard";
import { isKategori, KATEGORI_NAMN, KATEGORIER, type Kategori } from "@/lib/oversikt/kategori";
import { isPeriodVal, period, PERIOD_NAMN, PERIODER, type PeriodVal } from "@/lib/oversikt/period";
import { shopOversikt } from "@/lib/oversikt/shoppar";
import { listaRegister } from "@/lib/register/klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Översikt · Next Wave" };

const SIDA = "/newwave/craft/oversikt";
const kr = (n: number) => `${Math.round(n).toLocaleString("sv-SE")} kr`;
const tal = (n: number) => n.toLocaleString("sv-SE");
const en = (v: unknown) => (typeof v === "string" ? v : undefined);
const fraga = (o: Record<string, string | undefined>) => new URLSearchParams(Object.entries(o).filter((e): e is [string, string] => Boolean(e[1])));

function Andring({ nu, fore, mork }: { nu: number; fore: number; mork?: boolean }) {
  const a = forandring(nu, fore);
  if (a === null) return null;
  const upp = a >= 0;
  return (
    <span className={`m-marke ${mork ? (upp ? "m-gron" : "") : upp ? "m-gron" : "m-orange"}`} style={mork && !upp ? { background: "var(--m-stor-line)", color: "var(--m-stor-ink)" } : undefined}>
      {upp ? "+" : "−"}
      {Math.abs(Math.round(a * 100))} % mot perioden innan
    </span>
  );
}

const Pil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Översikten (krav 13): försäljningen över tid, det som väntar, de mest beställda produkterna och klubbarna. */
export default async function Oversikt({ searchParams }: { searchParams: Promise<{ period?: string; kategori?: string }> }) {
  const p = await searchParams;
  const val: PeriodVal = isPeriodVal(en(p.period)) ? (en(p.period) as PeriodVal) : "30";
  const kat = isKategori(en(p.kategori)) ? (en(p.kategori) as Kategori) : undefined;
  const har = fraga({ period: val === "30" ? undefined : val, kategori: kat });
  const vem = await behorigPersonal("rapporter", `${SIDA}${har.size ? `?${har}` : ""}`);
  const [d, shoppar, register, ordrar] = await Promise.all([
    dashboard({ bolag: vem.companyId, period: period(val), kategori: kat }),
    shopOversikt({ bolag: vem.companyId, limit: 1 }),
    listaRegister({ bolag: vem.companyId, limit: 1 }).catch(() => null),
    far(vem, "godkanna") ? antalPerLage(vem.companyId) : null,
  ]);
  const med = (andra: Record<string, string | undefined>) => {
    const u = new URLSearchParams(har);
    for (const [k, v] of Object.entries(andra)) {
      if (v) u.set(k, v);
      else u.delete(k);
    }
    return u.size ? `${SIDA}?${u}` : SIDA;
  };

  const vantar = [
    { href: "/newwave/craft/bestallningar?status=att_godkanna", namn: "Beställningar", rad: "Att godkänna", n: ordrar?.att_godkanna ?? 0 },
    { href: "/newwave/craft/oversikt/shoppar?lage=%C3%A5tg%C3%A4rd", namn: "Kräver åtgärd", rad: "Produkter som New Wave sagt nej till eller som har ändrats", n: shoppar.perLage["åtgärd"] },
    { href: "/newwave/craft/oversikt/shoppar?lage=godk%C3%A4nd", namn: "Godkända", rad: "Väntar på uppladdning till New Wave", n: shoppar.perLage["godkänd"] },
    { href: "/newwave/craft/register?status=andrad", namn: "Ändrade klubbar", rad: "Klubbregistret", n: far(vem, "register") ? (register?.perStatus.andrad ?? 0) : 0 },
  ].filter((v) => v.n > 0);
  const idag = new Date().toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Stockholm" });
  const ord = ["Inget", "En sak", "Två saker", "Tre saker", "Fyra saker"];
  const excel = `/api/v1/craft/oversikt/excel?${fraga({ period: val, kategori: kat })}`;

  return (
    <div className="m-sida">
      <Sidhuvud oga={idag.charAt(0).toUpperCase() + idag.slice(1)} titel={vantar.length ? <>{ord[vantar.length]} <em>väntar på er.</em></> : <>Allt är <em>i ordning.</em></>}>
        <a href={excel} className="m-knapp-tyst">
          Excel
        </a>
      </Sidhuvud>

      <Larm bolag={vem.companyId} />

      <div className="m-verktyg justify-between">
        <nav className="m-filter" aria-label="Period">
          {PERIODER.map((v) => (
            <Link key={v} href={med({ period: v === "30" ? undefined : v })} aria-current={val === v ? "page" : undefined}>
              {PERIOD_NAMN[v]}
            </Link>
          ))}
        </nav>
        <nav className="m-val" aria-label="Kategori">
          <Link href={med({ kategori: undefined })} aria-current={!kat ? "page" : undefined}>
            Alla
          </Link>
          {KATEGORIER.filter((k) => k !== "ovrigt").map((k) => (
            <Link key={k} href={med({ kategori: k })} aria-current={kat === k ? "page" : undefined}>
              {KATEGORI_NAMN[k]}
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-[14px]">
          <section className="m-stor m-upp flex min-h-[318px] flex-col overflow-hidden px-7 pt-7">
            <p className="m-oga">Försäljning · {PERIOD_NAMN[val].toLowerCase()}</p>
            <p className="m-varde mt-3.5">
              {tal(Math.round(d.nu.forsaljning))}
              <small className="ml-2 text-[22px] font-bold tracking-[-0.02em] text-[var(--m-stor-dam)]">kr</small>
            </p>
            <div className="mt-3 min-h-[26px]">
              <Andring nu={d.nu.forsaljning} fore={d.fore.forsaljning} mork />
            </div>
            <div className="-mx-7 mt-auto">
              <Kurva serie={d.serie.map((s) => ({ fran: s.fran, varde: s.forsaljning }))} enhet="kr" vecka={d.steg === "vecka"} />
            </div>
          </section>
          <div className="grid grid-cols-2 gap-[14px]">
            {[
              ["Ordrar", d.nu.ordrar, d.fore.ordrar, tal],
              ["Snittorder", d.nu.snittorder, d.fore.snittorder, kr],
              ["Klubbar med shop", d.nu.aktivaKlubbar, null, tal],
              ["Publicerade artiklar", d.nu.publiceradeArtiklar, null, tal],
            ].map(([namn, nu, fore, f], i) => (
              <div key={namn as string} className="m-kort m-upp grid gap-3 p-5" style={{ "--i": i + 1 } as React.CSSProperties}>
                <p className="m-oga">{namn as string}</p>
                <p className="m-tal">{(f as (n: number) => string)(nu as number)}</p>
                {fore !== null ? <Andring nu={nu as number} fore={fore as number} /> : null}
              </div>
            ))}
          </div>
        </div>

        <div className="grid content-start gap-[14px]">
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
          <Kort rubrik="Mest beställt">
            {d.toppProdukter.length ? (
              <ul>
                {d.toppProdukter.slice(0, 5).map((p) => (
                  <li key={p.sku} className="m-rad grid-cols-[minmax(0,1fr)_auto]">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{p.title}</span>
                      <span className="m-dam">{KATEGORI_NAMN[p.kategori]}</span>
                    </span>
                    <span className="text-right">
                      <span className="block font-semibold">{tal(p.antal)} st</span>
                      <span className="m-dam">{kr(p.forsaljning)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-tomt">Inga ordrar under perioden.</p>
            )}
          </Kort>
        </div>
      </div>

      <div className="grid gap-[14px] lg:grid-cols-2">
        <Kort rubrik="Klubbarna som säljer mest">
          {d.toppKlubbar.length ? (
            <ul>
              {d.toppKlubbar.slice(0, 6).map((k) => (
                <li key={k.clubId}>
                  <Link href={`/newwave/craft/oversikt/shoppar?klubb=${k.clubId}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{k.clubName}</span>
                      <span className="m-dam">
                        {tal(k.ordrar)} {k.ordrar === 1 ? "order" : "ordrar"}
                      </span>
                    </span>
                    <span className="font-semibold">{kr(k.forsaljning)}</span>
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
        <Kort rubrik="Shop men inga ordrar">
          {d.mojligheter.length ? (
            <ul>
              {d.mojligheter.slice(0, 6).map((k) => (
                <li key={k.clubId}>
                  <Link href={`/newwave/craft/oversikt/shoppar?klubb=${k.clubId}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                    <span className="min-w-0 truncate font-semibold">{k.clubName}</span>
                    <span className="m-dam">{tal(k.publicerade)} produkter</span>
                    <span className="m-rund">
                      <Pil />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-tomt">Alla klubbar med shop har ordrar.</p>
          )}
        </Kort>
      </div>
      <Link href="/newwave/craft/oversikt/shoppar" className="m-knapp-tyst justify-self-start">
        Alla shoppar
      </Link>
    </div>
  );
}
