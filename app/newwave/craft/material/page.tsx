import type { Metadata } from "next";
import { AgentStrip } from "@/components/newwave/craft/AgentStrip";
import { MaterialBoard } from "@/components/newwave/craft/MaterialBoard";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { craftData } from "@/lib/newwave/craft";
import { materialSuggestions } from "@/lib/newwave/craftAgent";
import { requireRole } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Material" };

export default async function CraftMaterial({ searchParams }: { searchParams: Promise<{ klubb?: string; kalla?: string; q?: string }> }) {
  await requireRole("craft", "/newwave/craft/material");
  const initial = await searchParams;
  const now = new Date().getTime();
  const data = await craftData(now);
  const materials = data.rows.flatMap((r) => r.materials).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="m-sida">
      <Sidhuvud oga="Skapa" titel="Material" />
      <AgentStrip collapsible suggestions={materialSuggestions(data, now)} />
      <MaterialBoard
        key={`${initial.q ?? ""}:${initial.klubb ?? ""}:${initial.kalla ?? ""}`}
        materials={materials}
        clubs={[...data.rows].sort((a, b) => a.name.localeCompare(b.name, "sv")).map((r) => ({ id: r.id, name: r.name, colors: r.colors, logo: r.logo, logoDark: r.logoDark, region: r.region, sports: r.sports, city: r.city }))}
        occasions={[...new Set(materials.map((m) => m.occasion))]}
        now={now}
        initial={initial}
      />
    </div>
  );
}
