import type { Metadata } from "next";
import { baraCraft } from "@/lib/konto/bolag";
import { Prisbevakning } from "@/components/poc/craft/Prisbevakning";
import { requireRole } from "@/lib/poc/auth";
import { butikRader, rapportRader } from "@/lib/prisbevakning/rapport";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Craft · Prisbevakning" };

/** Crafts prisbevakning: priserna per artikel, land och butik, med länk och källa, och utvecklingen mellan körningarna. */
export default async function PrisbevakningPage() {
  await requireRole("craft", "/newwave/craft/prisbevakning");
  await baraCraft("/newwave/craft/prisbevakning");
  const [alla, butiker] = await Promise.all([rapportRader().catch(() => []), butikRader().catch(() => [])]);
  // Crafts egen webbshop visas där minst en butik har artikeln i landet – som jämförelse. Hela sortimentets egna priser
  // (tusentals rader) står i Excel-filen.
  const hosButik = new Set(alla.filter((r) => !r.egen).map((r) => `${r.nyckel}|${r.land}`));
  const rader = alla.filter((r) => !r.egen || hosButik.has(`${r.nyckel}|${r.land}`));
  return <Prisbevakning rader={rader} butiker={butiker} />;
}
