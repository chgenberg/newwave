import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Flikar, flikens } from "@/components/oversikt/delar";
import { arPersonalMed } from "@/lib/konto/roller";
import { isKategori, KATEGORI_NAMN, KATEGORIER, type Kategori } from "@/lib/oversikt/kategori";
import { kravRapport } from "@/lib/oversikt/atkomst";
import { lasFilter } from "@/lib/oversikt/filter";
import { isShopLage, LAGE_NAMN, LAGEN, senasteAvlasning, type ShopLage, shopOversikt } from "@/lib/oversikt/shoppar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Shopparna · Next Wave" };

const SIDA = flikens("shoppar");
const PER_SIDA = 50;
const RAD = "m-rad grid-cols-[minmax(0,1fr)_36px] gap-y-1 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_110px_130px_80px_36px]";
const CLUB = /^[a-z0-9-]{1,80}$/;

const MARKE: Record<ShopLage, string> = { utkast: "m-gra", godkänd: "m-bla", publicerad: "m-gron", avpublicerad: "m-orange", åtgärd: "m-rod" };

type Params = { lage?: string; kategori?: string; klubb?: string; q?: string; sida?: string; bolag?: string };
const en = (v: unknown) => (typeof v === "string" ? v : undefined);

const datum = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" }) : "–");

const tid = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

const Pil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Översikten över klubbarnas shoppar (krav 9): varje produkt i varje klubbs shop, med läget och filter. */
export default async function Oversikt({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const lage = isShopLage(en(p.lage)) ? (en(p.lage) as ShopLage) : undefined;
  const kat = isKategori(en(p.kategori)) ? (en(p.kategori) as Kategori) : undefined;
  const klubb = CLUB.test(en(p.klubb) ?? "") ? en(p.klubb) : undefined;
  const q = en(p.q)?.slice(0, 80) || undefined;
  const sida = Math.max(1, Number(en(p.sida)) || 1);
  const annat = lasFilter({ bolag: p.bolag }).bolag;
  const har = new URLSearchParams(Object.entries({ lage, kategori: kat, klubb, q, bolag: annat }).filter((e): e is [string, string] => Boolean(e[1])));
  // En översikt som de andra: läsaren ser den också, men bara personalen går vidare till klubbens shop.
  const rapport = await kravRapport(`${SIDA}${har.size ? `?${har}` : ""}`, annat);
  const { vem, eget } = rapport;
  const bolag = rapport.bolag.id;
  if (eget) har.delete("bolag");
  const oppna = eget && arPersonalMed(vem.behorigheter);
  const Rad = ({ klubb: k, children }: { klubb: string; children: React.ReactNode }) => (oppna ? <Link href={`/newwave/craft/shoppar?klubb=${k}`} className={`m-rad-klick ${RAD}`}>{children}</Link> : <div className={RAD}>{children}</div>);
  const [o, avlast] = await Promise.all([shopOversikt({ bolag, lage, kategori: kat, clubId: klubb, q, limit: PER_SIDA * sida }), senasteAvlasning(bolag)]);

  // Adressen med ett filter ändrat (och sidindelningen nollställd).
  const med = (andra: Partial<Record<"lage" | "kategori" | "klubb" | "q" | "sida" | "bolag", string | undefined>>) => {
    const u = new URLSearchParams(har);
    for (const [k, v] of Object.entries(andra)) {
      if (v) u.set(k, v);
      else u.delete(k);
    }
    return u.size ? `${SIDA}?${u}` : SIDA;
  };
  const alla = LAGEN.reduce((n, l) => n + o.perLage[l], 0);
  const atgard = o.perLage["åtgärd"];

  return (
    <div className="m-sida">
      <Sidhuvud oga="Översikt" titel={atgard ? <>{atgard} {atgard === 1 ? "produkt" : "produkter"} <em>kräver åtgärd.</em></> : <>Klubbarnas <em>shoppar.</em></>}>
        <a href={`/api/v1/craft/oversikt/excel?${new URLSearchParams({ vad: "produkter", ...(lage ? { lage } : {}), ...(q ? { q } : {}), ...(klubb ? { klubb } : {}), ...(kat ? { kategori: kat } : {}), ...(eget ? {} : { bolag }) })}`} download className="m-knapp-tyst">
          Excel
        </a>
        {eget ? (
          <Link href="/newwave/craft/kanaler" className="m-knapp-tyst">
            Kanaler
          </Link>
        ) : null}
      </Sidhuvud>
      <Flikar aktiv="shoppar" filter={{ period: "30", klubbar: klubb ? [klubb] : [], kategori: kat, ...(eget ? {} : { bolag }) }} rapport={rapport} />

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
        {[
          ["Klubbar med shop", o.klubbarMedShop],
          ["Publicerade", o.perLage.publicerad],
          ["Väntar på uppladdning", o.perLage["godkänd"]],
          ["Kräver åtgärd", atgard],
        ].map(([namn, tal], i) => (
          <div key={namn} className="m-kort m-upp grid gap-4 p-5" style={{ "--i": i } as React.CSSProperties}>
            <p className="m-oga">{namn}</p>
            <p className="m-tal">{Number(tal).toLocaleString("sv-SE")}</p>
          </div>
        ))}
      </div>

      <div className="m-verktyg mt-2 justify-between">
        <nav className="m-filter" aria-label="Läge">
          <Link href={med({ lage: undefined })} aria-current={!lage ? "page" : undefined}>
            Alla <small>{alla}</small>
          </Link>
          {LAGEN.map((l) => (
            <Link key={l} href={med({ lage: l })} aria-current={lage === l ? "page" : undefined}>
              {LAGE_NAMN[l]} <small>{o.perLage[l]}</small>
            </Link>
          ))}
        </nav>
        <form action={SIDA} className="m-sok" role="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          {lage ? <input type="hidden" name="lage" value={lage} /> : null}
          {kat ? <input type="hidden" name="kategori" value={kat} /> : null}
          {klubb ? <input type="hidden" name="klubb" value={klubb} /> : null}
          {!eget ? <input type="hidden" name="bolag" value={bolag} /> : null}
          <input name="q" defaultValue={q} placeholder="Sök klubb, produkt eller design" aria-label="Sök" />
        </form>
      </div>
      <nav className="m-val" aria-label="Kategori">
        <Link href={med({ kategori: undefined })} aria-current={!kat ? "page" : undefined}>
          Alla kategorier
        </Link>
        {KATEGORIER.filter((k) => o.perKategori[k] || k === kat).map((k) => (
          <Link key={k} href={med({ kategori: k })} aria-current={kat === k ? "page" : undefined}>
            {KATEGORI_NAMN[k]} {o.perKategori[k]}
          </Link>
        ))}
        {klubb ? (
          <Link href={med({ klubb: undefined })} aria-current="page">
            {o.rader[0]?.clubName ?? klubb} ×
          </Link>
        ) : null}
        {!eget ? (
          <Link href={med({ bolag: undefined, klubb: undefined })} aria-current="page">
            {rapport.bolag.namn} ×
          </Link>
        ) : null}
      </nav>
      {avlast ? (
        <p className="m-dam" title="Läget läses ur New Waves katalog en gång om dygnet.">
          Avläst hos New Wave {tid(avlast)}
        </p>
      ) : null}

      <Kort>
        <div className="m-rad m-th hidden grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_110px_130px_80px_36px] md:grid">
          <span>Klubb</span>
          <span>Produkt</span>
          <span>Kategori</span>
          <span>Läge</span>
          <span>Synkad</span>
          <span />
        </div>
        {o.rader.length ? (
          <ul>
            {o.rader.map((r) => (
              <li key={r.clubProductId}>
                <Rad klubb={r.clubId}>
                  <span className="min-w-0 truncate font-semibold">{r.clubName}</span>
                  <span className="col-start-1 min-w-0 md:col-start-auto">
                    <span className="block truncate">{r.title}</span>
                    <span className="m-dam block truncate">{r.designName}</span>
                    {r.skal.length ? <span title={r.skal.join(" · ")} className="mt-1 block truncate text-[13px] font-semibold text-[var(--m-danger)]">{r.skal[0]}</span> : null}
                  </span>
                  <span className="m-dam hidden md:block">{KATEGORI_NAMN[r.kategori]}</span>
                  <span className="col-start-1 md:col-start-auto">
                    <span className={`m-marke ${MARKE[r.lage]}`}>{LAGE_NAMN[r.lage]}</span>
                    {r.hosNw ? <span className="m-dam mt-1 block text-[12.5px]">{r.hosNw.aktiv ? "Syns hos New Wave" : "Syns inte hos New Wave"}</span> : null}
                  </span>
                  <span className="m-dam hidden md:block">{datum(r.synkadAt)}</span>
                  {oppna ? (
                    <span className="m-rund col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto">
                      <Pil />
                    </span>
                  ) : null}
                </Rad>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">{alla ? "Inget med det här urvalet." : "Inga produkter i shopparna än."}</p>
        )}
      </Kort>
      {o.totalt > o.rader.length ? (
        <Link href={med({ sida: String(sida + 1) })} scroll={false} className="m-knapp-tyst justify-self-center">
          Visa fler ({o.totalt - o.rader.length})
        </Link>
      ) : null}
    </div>
  );
}
