import { notFound } from "next/navigation";
import { StatsSections } from "@/components/newwave/clubs/ShopSections";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { loadClubShop } from "@/lib/newwave/clubShop";

export const dynamic = "force-dynamic";

export default async function ClubStats({ params }: { params: Promise<{ id: string }> }) {
  const shop = await loadClubShop((await params).id);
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
