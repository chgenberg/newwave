import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StatsSections } from "@/components/newwave/clubs/ShopSections";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { ASA_IF } from "@/lib/newwave/club";
import { loadClubShop } from "@/lib/newwave/clubShop";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: `${ASA_IF.name} · Statistik` };

export default async function StatsPage() {
  const shop = await loadClubShop(ASA_IF.id);
  if (!shop) notFound();
  return (
    <div className="m-sida">
      <Sidhuvud oga="Senaste 30 dagarna" titel="Statistik" />
      <div>
        <StatsSections shop={shop} />
      </div>
    </div>
  );
}
