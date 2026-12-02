import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AgentStrip } from "@/components/newwave/craft/AgentStrip";
import { ClubList } from "@/components/newwave/craft/ClubList";
import { fmtN, INFO_ON_DARK } from "@/components/newwave/craft/parts";
import { Info } from "@/components/poc/craft/Info";
import { craftData } from "@/lib/newwave/craft";
import { clubSuggestions } from "@/lib/newwave/craftAgent";
import { CountUp } from "@/components/newwave/motion/Motion";
import { BARA_KLUBBFLODET } from "@/lib/poc/urval";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Klubbar" };

export default async function CraftClubs({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  // Dashboarden visar bara klubbflödet: översikten över klubbarna är dold, och startsidan leder till flödet.
  if (BARA_KLUBBFLODET) redirect("/newwave/craft/klubbkollektion");
  const { q } = await searchParams;
  const now = new Date().getTime();
  const data = await craftData(now);
  const { rows } = data;
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + f(r), 0);
  const active = rows.filter((r) => r.status === "aktiv").length;
  const decided = sum((r) => r.materials.filter((m) => m.gate === "släppt" && m.status !== "väntar").length);
  const approved = sum((r) => r.stats.approved);

  const stats = [
    { label: "Aktiva klubbar", value: `${active} av ${rows.length}` },
    { label: "Material, 30 dagar", value: fmtN(sum((r) => r.stats.created30)) },
    { label: "Godkänt", value: `${decided ? Math.round((approved / decided) * 100) : 0} %` },
    { label: "Till föreningarna", value: `${fmtN(Math.round(sum((r) => r.stats.revenue) / 1000))} tkr` },
  ];

  return (
    <div className="nw-page">
      <div className="flex items-center gap-2.5">
        <h1 className="nw-club-heading text-[26px] leading-tight text-[var(--club)] sm:text-[30px]">Klubbarna</h1>
        <Info label="Om klubbarna">Här finns alla föreningar som skapar merch och innehåll med Craft i hubben.</Info>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0 rounded-[var(--nw-radius)] border border-[var(--nw-line)] px-4 py-4 sm:px-5">
            <p className="truncate text-[12.5px] text-[var(--nw-muted)]">{s.label}</p>
            <p className="nw-club-heading mt-1.5 truncate text-[24px] leading-none text-[var(--club)] sm:text-[28px]"><CountUp value={s.value} /></p>
          </div>
        ))}
      </div>

      {/* Länken täcker hela plattan (after:inset-0); frågetecknet står bredvid länken, inte i den. */}
      <div className="relative mt-4 flex items-center gap-4 rounded-[var(--nw-radius)] bg-[var(--club)] px-5 py-4 text-white transition has-[a:hover]:opacity-95">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <Link href="/newwave/craft/grasrot" className="nw-club-heading min-w-0 text-[17px] after:absolute after:inset-0 after:rounded-[var(--nw-radius)]">
            Gräsrot 360 – betan med New Wave Group
          </Link>
          <Info label="Om Gräsrot 360" className={INFO_ON_DARK}>
            Tio föreningar är med i betan. Varje förening får märken, kulörer, wordmarks, webbshop, herobild, sociala medier och produktionsunderlag.
          </Info>
        </div>
        <span className="shrink-0 text-[14px] font-semibold" aria-hidden>
          Öppna →
        </span>
      </div>

      <div className="mt-4">
        <AgentStrip collapsible suggestions={clubSuggestions(data, now)} />
      </div>

      <div className="mt-8">
        <ClubList rows={rows} initialQuery={q} />
      </div>
    </div>
  );
}
