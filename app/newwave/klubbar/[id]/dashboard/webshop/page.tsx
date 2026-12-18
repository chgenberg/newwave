import { notFound } from "next/navigation";
import { WebshopSections } from "@/components/newwave/clubs/ShopSections";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { loadClubShop } from "@/lib/newwave/clubShop";

export const dynamic = "force-dynamic";

/** Det klubben ändrar i butiken: texterna, kontaktuppgifterna, fotot och sortimentet. */
export default async function ClubWebshop({ params }: { params: Promise<{ id: string }> }) {
  const shop = await loadClubShop((await params).id);
  if (!shop) notFound();
  return (
    <div className="m-sida">
      <Sidhuvud oga={shop.club.name} titel="Webshop" />
      <div>
        <WebshopSections shop={shop} />
      </div>
    </div>
  );
}
