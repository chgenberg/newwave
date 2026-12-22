import type { Metadata } from "next";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { SupportChat } from "@/components/newwave/SupportChat";
import { ASA_IF } from "@/lib/newwave/club";
import { hasOpenAIKey } from "@/lib/openai";

export const metadata: Metadata = { title: `${ASA_IF.name} · Support` };

/** Chatten är en AI: läget läses vid varje visning, så att den försvinner när AI stängs av. */
export const dynamic = "force-dynamic";

export default function SupportPage() {
  return (
    <div className="m-sida">
      <Sidhuvud oga="Hjälp" titel="Support" />
      {hasOpenAIKey("support") ? <SupportChat clubId={ASA_IF.id} /> : <p className="m-kort m-dam px-6 py-6">Chatten är avstängd.</p>}
    </div>
  );
}
