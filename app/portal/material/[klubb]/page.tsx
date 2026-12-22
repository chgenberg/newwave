import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { godkandaBilder } from "@/lib/bildmallar/korning";
import { FORMAT, FORMATEN } from "@/lib/bildmallar/motor";
import { portalen } from "../../klubbar";
import { Bilder } from "./Bilder";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Produktbilder · Next Wave" };

/** Klubbens godkända produktbilder ur bildmallarna (krav 16.9), att hämta i formatet man behöver. */
export default async function KlubbensBilder({ params }: { params: Promise<{ klubb: string }> }) {
  const { klubb } = await params;
  const sida = `/portal/material/${encodeURIComponent(klubb)}`;
  const { v, sparr } = await portalen(sida);
  if (sparr && !sparr.includes(klubb)) notFound();
  const bilder = await godkandaBilder(v.companyId, [klubb]);
  if (!bilder.length) notFound();
  return <Bilder oga={<Link href="/portal/material">Material</Link>} klubb={{ id: klubb, namn: bilder[0].clubName }} bilder={bilder.map((b) => ({ run: b.runId, namn: b.namn, format: b.format }))} format={FORMATEN.map((f) => ({ id: f, namn: FORMAT[f].namn, matt: `${FORMAT[f].bredd} × ${FORMAT[f].hojd}` }))} />;
}
