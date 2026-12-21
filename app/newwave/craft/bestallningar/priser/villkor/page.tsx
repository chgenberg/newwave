import type { Metadata } from "next";
import { PrisHuvud } from "@/components/b2b/PrisHuvud";
import { VillkorForm } from "@/components/b2b/VillkorForm";
import { villkor } from "@/lib/b2b/order";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { mailConfigured } from "@/lib/mail";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Villkor · Next Wave" };

/** Bolagets villkor för beställningarna (krav 11.4): texten, minsta antal, rabatten, godkännandet och beskeden. */
export default async function VillkorSida() {
  const v = await behorigPersonal("anvandare", "/newwave/craft/bestallningar/priser/villkor");
  return (
    <div className="m-sida">
      <PrisHuvud flik="/villkor" />
      <VillkorForm v={await villkor(v.companyId)} mejl={mailConfigured()} />
    </div>
  );
}
