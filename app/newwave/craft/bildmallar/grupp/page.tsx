import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listaMallar, utgangen } from "@/lib/bildmallar/mallar";
import { behorig } from "@/lib/konto/atkomst";
import { Grupp } from "./Grupp";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Gruppbild · Bildmallar · Next Wave" };

/** En gruppbild (krav 16.6): flera produkter eller färger uppställda av mallarnas egna foton, ny eller ändrad (`id`). */
export default async function Gruppsida({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const sida = "/newwave/craft/bildmallar/grupp";
  const vem = await behorig("design", id && /^bm-[a-f0-9]{12}$/.test(id) ? `${sida}?id=${id}` : sida);
  const alla = await listaMallar(vem.companyId);
  const nu = id ? alla.find((m) => m.id === id && m.grupp) : undefined;
  if (id && !nu) notFound();
  // Bara hela produkter på jämn botten går att frilägga: inte personer, miljöer, närbilder eller andra grupper.
  const produkter = alla.filter((m) => !m.grupp && ["studio", "galge", "vikt"].includes(m.typ) && !utgangen(m)).map((m) => ({ id: m.id, namn: m.namn }));
  return <Grupp oga={<Link href={nu ? `/newwave/craft/bildmallar/${nu.id}` : "/newwave/craft/bildmallar"}>{nu ? nu.namn : "Bildmallar"}</Link>} produkter={produkter.sort((a, b) => a.namn.localeCompare(b.namn, "sv"))} grupp={nu ? { id: nu.id, namn: nu.namn, upp: nu.grupp! } : null} />;
}
