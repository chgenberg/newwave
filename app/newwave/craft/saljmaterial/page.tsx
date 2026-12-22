import type { Metadata } from "next";
import { Saljmaterialet } from "@/components/salj/Lista";
import { inloggad } from "@/lib/konto/session";
import { saljarePersonal } from "@/lib/salj/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Säljmaterial · Next Wave" };

/** Bolagets säljblad, kataloger och presentationer (krav 8.1 och 14.3). */
export default async function Saljmaterial({ searchParams }: { searchParams: Promise<{ klubb?: string }> }) {
  const [s, p, inne] = await Promise.all([saljarePersonal("/newwave/craft/saljmaterial"), searchParams, inloggad()]);
  return <Saljmaterialet s={s} bas="/newwave/craft/saljmaterial" oga={inne?.company?.name} forval={p.klubb} />;
}
