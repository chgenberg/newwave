import type { Metadata } from "next";
import { AgentStrip } from "@/components/newwave/craft/AgentStrip";
import { CampaignResults } from "@/components/newwave/craft/CampaignResults";
import { Crest, fmtN } from "@/components/newwave/craft/parts";
import { Tal } from "@/components/newwave/craft/mall";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { craftData } from "@/lib/newwave/craft";
import { weeklySummary } from "@/lib/newwave/craftAgent";
import { nwProduct } from "@/lib/newwave/catalog";
import { requireRole } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Insikter" };

const DAY = 86_400_000;

function week(t: number) {
  const d = new Date(t);
  const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)));
  return Math.ceil(((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / DAY + 1) / 7);
}

/** Ett kort med rubrik och innehåll (mallen); `slut` står till höger om rubriken, t.ex. perioden. */
function Panel({ title, slut, children, className = "" }: { title: string; slut?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Kort rubrik={title} slut={slut} className={`min-w-0 ${className}`}>
      <div className="px-6 pb-6">{children}</div>
    </Kort>
  );
}

export default async function CraftInsights() {
  await requireRole("craft", "/newwave/craft/insikter");
  const now = new Date().getTime();
  const data = await craftData(now);
  const { rows } = data;
  const summary = weeklySummary(data, now);
  const all = rows.flatMap((r) => r.materials);

  const weeks = Array.from({ length: 12 }, (_, w) => {
    const to = now - (11 - w) * 7 * DAY;
    const inWeek = all.filter((m) => {
      const t = new Date(m.createdAt).getTime();
      return t > to - 7 * DAY && t <= to;
    });
    return { label: `v${week(to)}`, club: inWeek.filter((m) => m.from !== "Craft").length, craft: inWeek.filter((m) => m.from === "Craft").length };
  });
  const peak = Math.max(1, ...weeks.map((w) => w.club + w.craft));

  const approved = all.filter((m) => m.gate === "släppt" && m.status === "godkänd");
  const productCount = approved.flatMap((m) => m.products).reduce<Record<string, number>>((acc, id) => ({ ...acc, [id]: (acc[id] ?? 0) + 1 }), {});
  const topProducts = Object.entries(productCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id, n]) => ({ p: nwProduct(id), n }))
    .filter((x) => x.p);

  const occ = Object.entries(all.reduce<Record<string, number>>((acc, m) => ({ ...acc, [m.occasion]: (acc[m.occasion] ?? 0) + 1 }), {}))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7);
  const occMax = Math.max(1, ...occ.map(([, n]) => n));

  const funnel = [
    { label: "Skapat", n: all.length },
    { label: "Godkänt", n: approved.length },
    { label: "Produkter i butik", n: rows.reduce((n, r) => n + r.stats.inShop, 0) },
    { label: "Sålda", n: rows.reduce((n, r) => n + r.stats.sold, 0) },
  ];

  const usage = [...rows].sort((a, b) => b.stats.total - a.stats.total);
  const usageMax = Math.max(1, ...usage.map((r) => r.stats.total));

  return (
    <div className="m-sida">
      <Sidhuvud oga="Insikter" titel="Insikter" />

      <AgentStrip summary={summary.text} suggestions={summary.tips} />

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
        {funnel.map((f, i) => (
          <Tal key={f.label} oga={f.label} i={i} under={i > 0 && i < 2 ? `${Math.round((f.n / Math.max(1, funnel[i - 1].n)) * 100)} % av skapat` : undefined}>
            {fmtN(f.n)}
          </Tal>
        ))}
      </div>

      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Material per vecka" slut={<span className="m-dam">12 veckor</span>}>
          <div className="flex h-[180px] items-end gap-1.5 sm:gap-2.5">
            {weeks.map((w) => (
              <div key={w.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                <span className="text-[11px] tabular-nums text-[var(--m-muted)]">{w.club + w.craft || ""}</span>
                <div className="flex w-full flex-col overflow-hidden rounded-[6px]" style={{ height: `${((w.club + w.craft) / peak) * 130}px` }} title={`${w.label}: ${w.club} från klubbarna, ${w.craft} från Craft`}>
                  <div className="bg-[var(--m-line-2)]" style={{ flex: w.craft }} />
                  <div className="bg-[var(--m-ink)]" style={{ flex: w.club }} />
                </div>
                <span className="font-[family-name:var(--m-mono)] text-[10.5px] text-[var(--m-muted)]">{w.label}</span>
              </div>
            ))}
          </div>
          <div className="m-dam mt-4 flex gap-4 text-[12.5px]">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--m-ink)]" /> Klubbarnas agenter
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--m-line-2)]" /> Från Craft
            </span>
          </div>
        </Panel>

        <Panel title="Populäraste tillfällena">
          <ul className="flex flex-col gap-3">
            {occ.map(([o, n]) => (
              <li key={o} className="text-[13.5px]">
                <div className="flex justify-between gap-3">
                  <span className="truncate">{o}</span>
                  <span className="tabular-nums text-[var(--m-muted)]">{n}</span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-[var(--m-tint)]">
                  <div className="h-full rounded-full bg-[var(--m-ink)]" style={{ width: `${(n / occMax) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Kort rubrik="Kampanjer från Craft" slut={data.campaigns.length ? <span className="m-antal">{data.campaigns.length}</span> : undefined}>
        <CampaignResults campaigns={data.campaigns} clubs={rows.map((r) => ({ id: r.id, name: r.name, colors: r.colors, logo: r.logo }))} />
      </Kort>

      <Panel title="Mest godkända produkter">
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {topProducts.map(({ p, n }, i) => (
            <li key={p!.id} className="min-w-0">
              <div className="m-bild aspect-square shadow-[inset_0_0_0_1px_var(--m-line)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p!.photo} alt="" loading="lazy" />
                <span className="m-antal absolute left-2 top-2 bg-[var(--m-ink)]">{i + 1}</span>
              </div>
              <div className="mt-2 truncate text-[13.5px] font-semibold">{p!.name}</div>
              <p className="m-dam text-[12.5px]">{n} kampanjer</p>
            </li>
          ))}
        </ul>
      </Panel>

      <Kort rubrik="Användning per klubb">
        <div className="m-rad m-th grid-cols-[minmax(0,150px)_minmax(0,1fr)_auto] sm:grid-cols-[200px_minmax(0,1fr)_140px]">
          <span>Klubb</span>
          <span>Material</span>
          <span className="text-right">Totalt · godk.</span>
        </div>
        <ul>
          {usage.map((r) => (
            <li key={r.id} className="m-rad min-h-[52px] grid-cols-[minmax(0,150px)_minmax(0,1fr)_auto] text-[13.5px] sm:grid-cols-[200px_minmax(0,1fr)_140px]">
              <span className="flex min-w-0 items-center gap-2.5">
                <Crest name={r.name} logo={r.logo} colors={r.colors} size={24} />
                <span className="truncate font-semibold">{r.name}</span>
              </span>
              <span className="h-2 rounded-full bg-[var(--m-tint)]">
                <span className="block h-full rounded-full bg-[var(--m-ink)]" style={{ width: `${(r.stats.total / usageMax) * 100}%` }} />
              </span>
              <span className="text-right tabular-nums text-[var(--m-muted)]">
                <span className="font-semibold text-[var(--m-ink)]">{r.stats.total}</span> · {r.stats.approvalRate} %
              </span>
            </li>
          ))}
        </ul>
      </Kort>
    </div>
  );
}
