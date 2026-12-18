import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { klubbarMedProdukter } from "@/lib/bildmallar/korning";
import { hamtaMall, TYP_NAMN, TYPER } from "@/lib/bildmallar/mallar";
import { behorig } from "@/lib/konto/atkomst";
import { kan } from "@/lib/konto/roller";
import { TEMPLATES } from "@/lib/newwave/wordmark/templates";
import { pocClub } from "@/lib/poc/build";
import { Verktyg } from "./Verktyg";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Bildmall · Next Wave" };

/** Verktyget för en bildmall: ytorna, maskerna och klippytan på fotot, förhandsbilden för en klubb och körningen. */
export default async function Bildmall({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const vem = await behorig("design", `/newwave/craft/bildmallar/${id}`);
  const mall = await hamtaMall(id, vem.companyId);
  if (!mall) notFound();
  const medProdukter = await klubbarMedProdukter(vem.companyId);
  const forsta = medProdukter.length ? await pocClub(medProdukter[0]) : null;
  return (
    <Verktyg
      mall={mall}
      oga={<Link href="/newwave/craft/bildmallar">Bildmallar</Link>}
      typer={TYPER.map((t) => ({ id: t, namn: TYP_NAMN[t] }))}
      wordmarks={TEMPLATES.map((t) => ({ id: t.id, namn: t.name, stil: t.style }))}
      medProdukter={medProdukter.length}
      klubb={forsta ? { id: forsta.id, namn: forsta.name } : null}
      kanGodkanna={vem.roll === null || kan(vem.roll, "godkanna")}
    />
  );
}
