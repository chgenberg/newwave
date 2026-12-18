/* eslint-disable @next/next/no-img-element -- mockups och kollektionens bilder */
import Link from "next/link";
import { kr } from "@/components/newwave/clubshop/pricing";
import type { ClubShopStats, Counts } from "@/lib/newwave/clubShopStats";

const DATE = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short" });
const WHEN = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

export const KPIS: { key: keyof Counts; label: string; money?: boolean }[] = [
  { key: "visits", label: "Besök" },
  { key: "views", label: "Visade varor" },
  { key: "clicks", label: "Klick till Intersport" },
  { key: "carts", label: "I varukorgen" },
  { key: "orders", label: "Beställningar" },
  { key: "sales", label: "Försäljning", money: true },
];

export const BOX = "m-kort p-5 min-[900px]:p-6";

function change(cur: number, prev: number) {
  if (!prev) return cur ? "ny" : "";
  const pct = Math.round(((cur - prev) / prev) * 100);
  return `${pct > 0 ? "+" : ""}${pct} %`;
}

/** En del av sidan (mallen): kortets rubrik över innehållet, som själv står i kort. */
export function Section({ id, title, text, children }: { id: string; title: string; text?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-rubrik`} className="mt-10 scroll-mt-24 first:mt-0">
      <h2 id={`${id}-rubrik`} className="m-rubrik2 px-1">
        {title}
      </h2>
      {text ? <p className="m-dam mt-1 px-1">{text}</p> : null}
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

/** Nyckeltalen för perioden, med ändringen mot perioden innan. */
export function KpiTiles({ stats, keys = KPIS.map((k) => k.key) }: { stats: ClubShopStats; keys?: (keyof Counts)[] }) {
  return (
    <ul className={`grid grid-cols-2 gap-[14px] ${keys.length > 3 ? "min-[700px]:grid-cols-3 min-[1100px]:grid-cols-6" : "min-[700px]:grid-cols-3 [&>li:last-child]:col-span-2 min-[700px]:[&>li:last-child]:col-span-1"}`}>
      {KPIS.filter((k) => keys.includes(k.key)).map((k) => {
        const delta = change(stats.totals[k.key], stats.prev[k.key]);
        return (
          <li key={k.key} className="m-kort min-w-0 px-5 py-4">
            <span className={`m-oga-utan line-clamp-2 ${keys.length > 3 ? "min-h-[29px]" : ""}`}>{k.label}</span>
            <span className="m-tal m-num mt-3 block truncate text-[28px]">{k.money ? kr(stats.totals[k.key]) : stats.totals[k.key].toLocaleString("sv-SE")}</span>
            <p className="mt-2.5 h-6">{delta ? <span className={`m-marke ${delta.startsWith("-") ? "m-rod" : "m-gron"}`}>{delta}</span> : null}</p>
          </li>
        );
      })}
    </ul>
  );
}

export function VisitsChart({ stats }: { stats: ClubShopStats }) {
  const { days, totals } = stats;
  const peak = Math.max(1, ...days.map((d) => d.visits));
  const conversion = totals.visits ? Math.round((totals.orders / totals.visits) * 1000) / 10 : 0;
  return (
    <div className={BOX}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="m-rubrik2">Besök per dag</p>
        <p className="m-dam">{totals.visits ? `${conversion.toLocaleString("sv-SE")} % av besöken blev en beställning` : "Inga besök än."}</p>
      </div>
      <div className="mt-4 flex h-32 items-end gap-[3px]" role="img" aria-label={`Besök per dag de senaste ${days.length} dagarna, högst ${peak} på en dag`}>
        {days.map((d) => (
          <span key={d.date} title={`${DATE.format(new Date(d.date))}: ${d.visits} besök, ${d.orders} beställningar`} className="relative flex-1 rounded-t-[3px] bg-[var(--m-ink)]" style={{ height: `${Math.max(2, (d.visits / peak) * 100)}%`, opacity: d.visits ? 0.85 : 0.12 }}>
            {d.orders ? <span className="absolute -top-2.5 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-[var(--m-gron)]" /> : null}
          </span>
        ))}
      </div>
      <div className="mt-2 flex justify-between font-[family-name:var(--m-mono)] text-[11px] text-[var(--m-muted)]">
        <span>{DATE.format(new Date(days[0].date))}</span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--m-gron)]" /> dag med beställning
        </span>
        <span>{DATE.format(new Date(days.at(-1)!.date))}</span>
      </div>
    </div>
  );
}

/** Varorna som visats, klickats och sålts mest. */
export function TopItems({ stats, items }: { stats: ClubShopStats; items: { id: string; name: string; image: string; href: string }[] }) {
  const byId = new Map(items.map((it) => [it.id, it]));
  const score = (c: ClubShopStats["items"][string]) => c.orders * 5 + c.clicks * 2 + c.views;
  const top = Object.entries(stats.items)
    .flatMap(([id, c]) => {
      const it = byId.get(id);
      return it ? [{ it, c }] : [];
    })
    .sort((a, b) => score(b.c) - score(a.c))
    .slice(0, 6);
  return (
    <section className="m-kort m-lista">
      <div className="m-list-huvud">
        <h3 className="m-rubrik2">Populärast</h3>
      </div>
      {top.length ? (
        <ul>
          {top.map(({ it, c }) => (
            <li key={it.id} className="m-rad grid-cols-[48px_minmax(0,1fr)] gap-y-1 py-2.5 sm:grid-cols-[48px_minmax(0,1fr)_auto]">
              <span className="m-bild row-span-2 h-12 w-12 sm:row-span-1">
                <img src={it.image} alt="" loading="lazy" />
              </span>
              <Link href={it.href} className="truncate text-[14.5px] font-semibold hover:underline">
                {it.name}
              </Link>
              <span className="m-dam m-num text-[12.5px] sm:text-right">
                {c.views} {c.views === 1 ? "visning" : "visningar"} · {c.clicks} klick · <b className="text-[var(--m-ink)]">{c.orders} sålda</b>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-tomt">Inga visningar än.</p>
      )}
    </section>
  );
}

export function RecentOrders({ stats, max = 6 }: { stats: ClubShopStats; max?: number }) {
  return (
    <section className="m-kort m-lista">
      <div className="m-list-huvud">
        <h3 className="m-rubrik2">Senaste beställningarna</h3>
      </div>
      {stats.orders.length ? (
        <ul>
          {stats.orders.slice(0, max).map((o) => (
            <li key={o.number} className="m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-3">
              <span className="font-semibold">{o.number}</span>
              <span className="m-num font-semibold">{kr(o.total)}</span>
              <span className="m-dam col-span-2 truncate">
                {WHEN.format(new Date(o.at))} · {o.lines.map((l) => `${l.qty} × ${l.name}${l.flock ? " med namn" : ""}`).join(", ")}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-tomt">Inga beställningar än.</p>
      )}
    </section>
  );
}
