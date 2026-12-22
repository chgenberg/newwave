import type { Metadata } from "next";
import { Nytt } from "@/components/forslag/Nytt";
import { saljarePersonal } from "@/lib/salj/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nytt förslag · Next Wave" };

const ett = (v: string | string[] | undefined) => (typeof v === "string" && /^[a-z0-9-]{1,120}$/.test(v) ? v : undefined);

export default async function NyttTill({ searchParams }: { searchParams: Promise<{ klubb?: string | string[]; kund?: string | string[]; mockuper?: string | string[] }> }) {
  const [s, p] = await Promise.all([saljarePersonal("/newwave/craft/forslag/ny"), searchParams]);
  return <Nytt s={s} bas="/newwave/craft/forslag" klubb={ett(p.klubb)} kund={ett(p.kund)} mockuper={p.mockuper === "1"} />;
}
