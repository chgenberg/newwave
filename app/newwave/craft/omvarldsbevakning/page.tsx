import type { Metadata } from "next";
import { baraCraft } from "@/lib/konto/bolag";
import { Omvarldsbevakning } from "@/components/poc/craft/Omvarldsbevakning";
import { requireRole } from "@/lib/poc/auth";
import { omvarldsData } from "@/lib/omvarld/db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Craft · Omvärldsbevakning" };

/** Crafts omvärldsbevakning: var sökorden nämns på nätet, med källa, datum, utdrag och en kort analys – vecka för vecka. */
export default async function OmvarldsbevakningPage() {
  await requireRole("craft", "/newwave/craft/omvarldsbevakning");
  await baraCraft("/newwave/craft/omvarldsbevakning");
  const data = await omvarldsData().catch(() => ({ sokord: [], traffar: [], analyser: [], pagar: false, senast: null }));
  return <Omvarldsbevakning {...data} />;
}
