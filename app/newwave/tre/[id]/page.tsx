import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Plagg3DLat } from "@/components/nwg/Plagg3DLat";
import { nwgTre } from "@/lib/nwg/tre";
import { getClubProduct } from "@/lib/poc/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Plagget i 3D", robots: { index: false, follow: false } };

/** Så många grader är plagget vridet i bilden. Ändras den ska `VERSION` i lib/nwg/trebild.ts höjas, så att bilderna görs om. */
const VRID = -17;

/**
 * Bara plagget i 3D, över hela fönstret på ljus botten: klubbprodukten i sin färg med trycket i sin yta, lätt vridet.
 * Sidan finns för serverns egen webbläsare, som tar 3D-bilden till klubbens mejl här (lib/nwg/trebild.ts). Den ligger
 * bakom sajtlösenordet som allt annat och visar inget som inte shoppens produktsida också visar.
 * `/newwave/tre/<klubbproduktens id>`
 */
export default async function TreBildSida({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = /^[A-Za-z0-9-]{1,60}$/.test(id) ? await getClubProduct(id, null).catch(() => null) : null;
  const tre = p ? nwgTre(p) : null;
  if (!tre) notFound();
  return (
    <div id="tre-bild" className="fixed inset-0 z-[2147483000] bg-[#F3F2EF]">
      <Plagg3DLat modell={tre.modell} farg={tre.farg} tryck={tre.tryck} vy={tre.vy} vrid={VRID} className="absolute inset-0" />
    </div>
  );
}
