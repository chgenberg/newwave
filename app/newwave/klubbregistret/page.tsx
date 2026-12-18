import type { Metadata } from "next";
import { ClubRegistry } from "@/components/newwave/clubs/ClubRegistry";
import { HubRam } from "@/components/newwave/HubFooter";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";

export const metadata: Metadata = { title: "Klubbregistret · Next Wave" };

/** Klubbregistret (mallen): märket leder tillbaka till ingångarna. */
export default function ClubRegistryPage() {
  return (
    <HubRam bredd={1480}>
      <div className="m-sida">
        <Sidhuvud oga="Sveriges föreningar" titel="Klubbregistret" />
        <ClubRegistry />
      </div>
    </HubRam>
  );
}
