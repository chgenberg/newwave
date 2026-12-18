import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { idag, Kronor, Nyckeltal, RundPil } from "@/components/newwave/shop/MallDelar";
import { ACTORS, LEGS, PAYLOADS } from "@/lib/newwave/hub";
import { type FeedEntry, hubLive } from "@/lib/newwave/nwHub";
import { fmtWhen, sek } from "@/lib/newwave/reseller";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "New Waves dashboard" };

const SOURCE: Record<string, string> = {
  Återförsäljare: "m-bla",
  Craft: "m-gra",
  Klubb: "m-gul",
  "New Wave": "m-lila",
};

/** Så många händelser syns direkt i Live; resten ligger bakom Visa alla. */
const FORST = 6;

function Handelse({ f }: { f: FeedEntry }) {
  return (
    <li>
      <Link href={f.href ?? "/newwave"} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] py-3 sm:grid-cols-[92px_minmax(0,1fr)_36px]">
        <span className="m-dam hidden text-[13px] sm:block">{fmtWhen(f.at)}</span>
        <span className="min-w-0">
          <span className="block text-[14px] sm:truncate">
            <span className="font-semibold">{f.who}</span> · {f.text}
          </span>
          <span className="mt-1 flex items-center gap-2">
            <span className={`m-marke ${SOURCE[f.source]}`}>{f.source}</span>
            <span className="m-dam text-[12.5px] sm:hidden">{fmtWhen(f.at)}</span>
          </span>
        </span>
        <RundPil />
      </Link>
    </li>
  );
}

export default async function NewWaveHome() {
  const live = await hubLive();
  const maxPayload = Math.max(1, ...Object.values(live.payloads));
  const n = live.stats.toStart;

  return (
    <div className="m-sida">
      <Sidhuvud
        oga={idag()}
        titel={
          n ? (
            <>
              {n} {n === 1 ? "order" : "ordrar"} <em>väntar på start.</em>
            </>
          ) : (
            <>
              Hubben <em>just nu.</em>
            </>
          )
        }
      />

      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-rows-[minmax(0,1fr)_auto] gap-[14px]">
          <Nyckeltal
            stor
            oga="Orderintäkt 30 dagar"
            varde={sek(live.stats.revenue30)}
            href="/newwave/new-wave/aterforsaljare"
            under={
              <span className="m-dam">
                {live.stats.shops} webbshoppar · {live.stats.clubsLive} klubbutiker
              </span>
            }
            className="min-h-[210px]"
          />
          <div className="grid grid-cols-2 gap-[14px] sm:grid-cols-3">
            <Nyckeltal oga="Att starta" varde={String(live.stats.toStart)} href="/newwave/new-wave/ordrar" />
            <Nyckeltal oga="I produktion" varde={String(live.stats.inProd)} href="/newwave/new-wave/ordrar" />
            <Nyckeltal oga="Levererat 30 dagar" varde={String(live.stats.delivered30)} href="/newwave/new-wave/ordrar" className="col-span-2 sm:col-span-1" />
          </div>
        </div>

        <Kort rubrik="Hos aktörerna">
          <ul>
            {ACTORS.map((a) => {
              const v = live.actors[a.id];
              return (
                <li key={a.id} className="m-rad min-h-[60px] grid-cols-[minmax(0,1fr)_auto] py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{a.name}</span>
                    <span className="m-dam block truncate">{v.detail}</span>
                  </span>
                  <span className="m-num whitespace-nowrap text-[14px] font-semibold">{v.value}</span>
                </li>
              );
            })}
          </ul>
        </Kort>
      </div>

      <section className="grid gap-[14px] pt-4" aria-labelledby="benen">
        <h2 id="benen" className="m-rubrik2">
          De sju benen
        </h2>
        <ul className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
          {LEGS.map((leg) => {
            const l = live.legs[leg.id];
            return (
              <li key={leg.id} className="min-w-0">
                <Link href={l.href} className="m-kort m-kort-lyft flex h-full min-h-[168px] flex-col justify-between gap-5 p-[22px]">
                  <p className="m-oga-utan">
                    {leg.n} · {leg.title}
                  </p>
                  <div className="min-w-0">
                    <div className="m-tal truncate text-[28px] sm:text-[34px]">
                      <Kronor text={l.value} />
                    </div>
                    <p className="mt-2 text-[14px] font-semibold leading-snug">{l.label}</p>
                    <p className="m-dam mt-0.5 line-clamp-2 text-[13px]">{l.detail}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <Kort rubrik="Paket via API">
          <ul>
            {PAYLOADS.map((p) => (
              <li key={p.id} className="m-rad min-h-[60px] grid-cols-1 gap-2 py-3">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-[14px]">{p.label}</span>
                  <span className="m-num shrink-0 font-semibold">{live.payloads[p.id]}</span>
                </span>
                <span className="block h-1.5 overflow-hidden rounded-full bg-[var(--m-line)]">
                  <span className="block h-full rounded-full bg-[var(--m-accent)]" style={{ width: `${Math.max(4, (live.payloads[p.id] / maxPayload) * 100)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </Kort>

        <Kort
          rubrik={
            <span className="inline-flex items-center gap-2.5">
              <span className="m-prick" aria-hidden />
              Live
            </span>
          }
        >
          <ul>
            {live.feed.slice(0, FORST).map((f, i) => (
              <Handelse key={`${f.at}-${i}`} f={f} />
            ))}
          </ul>
          {live.feed.length > FORST ? (
            <details className="group">
              <summary className="m-rad m-rad-klick min-h-[52px] cursor-pointer list-none text-[13.5px] font-semibold [&::-webkit-details-marker]:hidden">
                <span className="group-open:hidden">Visa alla {live.feed.length}</span>
                <span className="hidden group-open:inline">Visa färre</span>
              </summary>
              <ul>
                {live.feed.slice(FORST).map((f, i) => (
                  <Handelse key={`${f.at}-${i}`} f={f} />
                ))}
              </ul>
            </details>
          ) : null}
        </Kort>
      </div>
    </div>
  );
}
