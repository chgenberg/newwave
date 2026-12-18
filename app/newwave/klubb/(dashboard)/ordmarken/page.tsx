import type { Metadata } from "next";
import Link from "next/link";
import { ClubWordmarks } from "@/components/newwave/ClubWordmarks";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { ASA_IF } from "@/lib/newwave/club";

export const metadata: Metadata = { title: `${ASA_IF.name} · Wordmarks` };

export default function WordmarksPage() {
  return (
    <div className="m-sida">
      <Sidhuvud oga="Skapa" titel="Wordmarks">
        <Link href={`/newwave/klubbar/${ASA_IF.id}`} className="m-knapp-tyst">
          Se dem på plaggen
        </Link>
      </Sidhuvud>
      <ClubWordmarks clubId={ASA_IF.id} colorsHref="/newwave/klubb/varumarke" className="" />
    </div>
  );
}
