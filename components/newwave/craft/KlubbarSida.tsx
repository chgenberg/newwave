import Link from "next/link";
import { AgentStrip } from "@/components/newwave/craft/AgentStrip";
import { ClubList } from "@/components/newwave/craft/ClubList";
import { Pil, Tal } from "@/components/newwave/craft/mall";
import { fmtN } from "@/components/newwave/craft/parts";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { CountUp } from "@/components/newwave/motion/Motion";
import { craftData } from "@/lib/newwave/craft";
import { clubSuggestions } from "@/lib/newwave/craftAgent";

/** Dagen överst, som på Merchins översikt: "Fredag 18 december". */
const idag = (t: number) => {
  const s = new Intl.DateTimeFormat("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Stockholm" }).format(new Date(t));
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Klubbarna: nyckeltalen, Gräsrot 360, Craft-agentens förslag och listan. Sidan (app/newwave/craft/page.tsx) visar den när klubbflödet inte är ensamt. */
export async function KlubbarSida({ q }: { q?: string }) {
  const now = new Date().getTime();
  const data = await craftData(now);
  const { rows } = data;
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + f(r), 0);
  const active = rows.filter((r) => r.status === "aktiv").length;
  const decided = sum((r) => r.materials.filter((m) => m.gate === "släppt" && m.status !== "väntar").length);
  const approved = sum((r) => r.stats.approved);

  const stats = [
    { label: "Aktiva klubbar", value: `${active} av ${rows.length}` },
    { label: "Material 30 d", value: fmtN(sum((r) => r.stats.created30)) },
    { label: "Godkänt", value: `${decided ? Math.round((approved / decided) * 100) : 0} %` },
    { label: "Till föreningarna", value: `${fmtN(Math.round(sum((r) => r.stats.revenue) / 1000))} tkr` },
  ];

  return (
    <div className="m-sida">
      <Sidhuvud oga={idag(now)} titel="Klubbar" />

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
        {stats.map((s, i) => (
          <Tal key={s.label} oga={s.label} i={i}>
            <CountUp value={s.value} />
          </Tal>
        ))}
      </div>

      <Link href="/newwave/craft/grasrot" className="m-kort m-kort-lyft flex min-h-[66px] items-center gap-4 px-6 py-4 no-underline [&:hover_.m-rund]:bg-[var(--m-ink)] [&:hover_.m-rund]:text-[var(--m-on-ink)]">
        <span className="min-w-0 flex-1">
          <span className="m-rubrik2 block truncate">Gräsrot 360</span>
          <span className="m-dam block truncate">Betan med New Wave Group</span>
        </span>
        <Pil />
      </Link>

      <AgentStrip collapsible suggestions={clubSuggestions(data, now)} />

      <ClubList rows={rows} initialQuery={q} />
    </div>
  );
}
