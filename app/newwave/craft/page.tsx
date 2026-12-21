import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KlubbarSida } from "@/components/newwave/craft/KlubbarSida";
import { inloggad, OVERSIKT, personal } from "@/lib/konto/session";
import { BARA_KLUBBFLODET } from "@/lib/poc/urval";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Klubbar" };

export default async function CraftClubs({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  // Den som inte arbetar i klubbflödet (läsaren) börjar på översikten.
  const inne = await inloggad();
  if (inne && !personal(inne)) redirect(OVERSIKT);
  // Dashboarden visar bara klubbflödet: översikten över klubbarna är dold, och startsidan leder till flödet.
  if (BARA_KLUBBFLODET) redirect("/newwave/craft/klubbkollektion");
  const { q } = await searchParams;
  return <KlubbarSida q={q} />;
}
