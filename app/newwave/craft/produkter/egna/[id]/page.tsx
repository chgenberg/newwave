import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { anvandning, egenProdukt, kategorierFor, laddaEgna, regelFor } from "@/lib/egna/lager";
import type { Regel, Teknik } from "@/lib/egna/typer";
import { behorig } from "@/lib/konto/atkomst";
import { EgenVerktyg } from "./EgenVerktyg";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Egen produkt · Next Wave" };

/** En egen produkt (krav U2 5.1–5.3): uppgifterna, färgerna med foton och ytorna ritade på fotot. `ny` = en ny produkt. */
export default async function Egen({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await behorig("anvandare", `/newwave/craft/produkter/egna/${id}`);
  await laddaEgna();
  const produkt = id === "ny" ? null : await egenProdukt(v.companyId, id);
  if (id !== "ny" && !produkt) notFound();
  const kategorier = kategorierFor(v.companyId);
  const regler = Object.fromEntries(kategorier.map((k) => [k.id, Object.fromEntries(k.tekniker.map((t) => [t, regelFor(v.companyId, k.id, t)])) as Partial<Record<Teknik, Regel>>]));
  const hos = produkt ? await anvandning(produkt.sku) : null;
  return <EgenVerktyg produkt={produkt} kategorier={kategorier} regler={regler} hos={hos} oga={<Link href="/newwave/craft/produkter">Produkter</Link>} />;
}
