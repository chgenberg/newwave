import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Forslagen } from "@/components/forslag/Lista";
import { inloggad } from "@/lib/konto/session";
import { saljarePersonal } from "@/lib/salj/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Förslag · Next Wave" };

/** Förslagen till kunderna (krav 14.3) och kundernas svar. `?klubb=` börjar ett nytt till klubben. */
export default async function CraftsForslag({ searchParams }: { searchParams: Promise<{ klubb?: string }> }) {
  const [s, p, inne] = await Promise.all([saljarePersonal("/newwave/craft/forslag"), searchParams, inloggad()]);
  if (typeof p.klubb === "string" && p.klubb) redirect(`/newwave/craft/forslag/ny?klubb=${encodeURIComponent(p.klubb)}`);
  return <Forslagen s={s} bas="/newwave/craft/forslag" oga={inne?.company?.name} />;
}
