import type { Metadata } from "next";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { SupportChat } from "@/components/newwave/SupportChat";
import { ASA_IF } from "@/lib/newwave/club";

export const metadata: Metadata = { title: `${ASA_IF.name} · Support` };

export default function SupportPage() {
  return (
    <div className="m-sida">
      <Sidhuvud oga="Hjälp" titel="Support" />
      <SupportChat clubId={ASA_IF.id} />
    </div>
  );
}
