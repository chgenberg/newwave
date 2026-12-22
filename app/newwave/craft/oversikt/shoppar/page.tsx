import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Flikar, flikens } from "@/components/oversikt/delar";
import { FilterRuta } from "@/components/oversikt/Filter";
import { SokFalt } from "@/components/oversikt/Lista";
import { arPersonalMed } from "@/lib/konto/roller";
import { type Fraga, filterFraga } from "@/lib/oversikt/filter";
import { KATEGORI_NAMN, KATEGORIER } from "@/lib/oversikt/kategori";
import { en, excelfil, oversiktssida } from "@/lib/oversikt/sida";
import { isShopLage, LAGE_NAMN, LAGEN, senasteAvlasning, type ShopLage, shopOversikt } from "@/lib/oversikt/shoppar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Shopparna · Next Wave" };

const SIDA = flikens("shoppar");
const PER_SIDA = 50;
const RAD = "m-rad grid-cols-[minmax(0,1fr)_36px] gap-y-1 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_110px_130px_80px_36px]";
const MARKE: Record<ShopLage, string> = { utkast: "m-gra", godkänd: "m-bla", publicerad: "m-gron", avpublicerad: "m-orange", åtgärd: "m-rod" };

const datum = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" }) : "–");

const tid = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

const Pil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Översikten över klubbarnas shoppar (krav 9): varje produkt i varje klubbs shop, med läget och filter. */
export default async function Shopparna({ searchParams }: { searchParams: Promise<Fraga> }) {
  // En översikt som de andra: läsaren ser den också, men bara personalen går vidare till klubbens shop.
  const sidan = await oversiktssida(searchParams, SIDA);
  const { rapport, filter, urval, q: fraga } = sidan;
  const { vem, eget } = rapport;
  const bolag = rapport.bolag.id;
  const lage = isShopLage(fraga.lage) ? fraga.lage : undefined;
  const q = en(fraga.q);
  const sida = Math.min(100, Math.max(1, Math.floor(Number(en(fraga.sida))) || 1));
  const kat = filter.kategori;
  const oppna = eget && arPersonalMed(vem.behorigheter);
  const Rad = ({ klubb: k, children }: { klubb: string; children: React.ReactNode }) => (oppna ? <Link href={`/newwave/craft/shoppar?klubb=${k}`} className={`m-rad-klick ${RAD}`}>{children}</Link> : <div className={RAD}>{children}</div>);
  const [o, avlast] = await Promise.all([shopOversikt({ bolag, lage, kategori: kat, klubbar: urval.klubbar, sku: urval.sku, q, limit: PER_SIDA * sida }), senasteAvlasning(bolag)]);

  // Adressen med något ändrat (och sidindelningen nollställd). Perioden gäller inte här men följer med till de andra sidorna.
  const med = (andra: Parameters<typeof sidan.med>[1], egna: { lage?: string; q?: string; sida?: string } = {}) => sidan.med(SIDA, andra, { lage, q, ...egna });
  const dolda = filterFraga(filter);
  if (lage) dolda.set("lage", lage);
  const alla = LAGEN.reduce((n, l) => n + o.perLage[l], 0);
  const atgard = o.perLage["åtgärd"];

  return (
    <div className="m-sida">
      <Sidhuvud oga="Översikt" titel={atgard ? <>{atgard} {atgard === 1 ? "produkt" : "produkter"} <em>kräver åtgärd.</em></> : <>Klubbarnas <em>shoppar.</em></>}>
        <a href={excelfil(sidan, "produkter", { lage, q })} download className="m-knapp-tyst">
          Excel
        </a>
        {eget ? (
          <Link href="/newwave/craft/kanaler" className="m-knapp-tyst">
            Kanaler
          </Link>
        ) : null}
      </Sidhuvud>
      <Flikar aktiv="shoppar" filter={filter} rapport={rapport} />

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
          <Link href={med({}, { lage: undefined })} aria-current={!lage ? "page" : undefined}>
            Alla <small>{alla}</small>
          </Link>
          {LAGEN.map((l) => (
            <Link key={l} href={med({}, { lage: l })} aria-current={lage === l ? "page" : undefined}>
              {LAGE_NAMN[l]} <small>{o.perLage[l]}</small>
            </Link>
          ))}
        </nav>
        <div className="m-verktyg">
          <SokFalt sida={SIDA} dolda={dolda} q={q} placeholder="Sök klubb, produkt eller design" />
          <FilterRuta sida={SIDA} filter={filter} falt={["bolag", "klubb", "artikel"]} valdaKlubbar={sidan.klubbar} valdArtikel={sidan.artikel} bolagen={rapport.bolagen} bolag={bolag} andra={{ lage, q }} />
        </div>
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
        {sidan.klubbar.slice(0, 8).map((k) => (
          <Link key={k.id} href={med({ klubb: filter.klubbar.filter((x) => x !== k.id).join(",") || undefined })} aria-current="page" aria-label={`Ta bort ${k.namn}`}>
            {k.namn} ×
          </Link>
        ))}
        {sidan.klubbar.length > 8 ? (
          <Link href={med({ klubb: undefined })} aria-current="page">
            {sidan.klubbar.length - 8} klubbar till ×
          </Link>
        ) : null}
        {sidan.artikel ? (
          <Link href={med({ artikel: undefined })} aria-current="page" aria-label={`Ta bort ${sidan.artikel.namn}`}>
            {sidan.artikel.namn} ×
          </Link>
        ) : null}
        {!eget ? (
          <Link href={med({ bolag: undefined, klubb: undefined, artikel: undefined })} aria-current="page">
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
        <Link href={med({}, { sida: String(sida + 1) })} scroll={false} className="m-knapp-tyst justify-self-center">
          Visa fler ({o.totalt - o.rader.length})
        </Link>
      ) : null}
    </div>
  );
}
