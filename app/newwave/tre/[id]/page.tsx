import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Plagg3DLat } from "@/components/nwg/Plagg3DLat";
import { farSeProdukt, giltigBildSignatur } from "@/lib/koppling/bildatkomst";
import { nwgTre } from "@/lib/nwg/tre";
import { getClubProduct } from "@/lib/poc/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Plagget i 3D", robots: { index: false, follow: false } };

/** Så många grader är plagget vridet i bilden. Ändras den ska `VERSION` i lib/nwg/trebild.ts höjas, så att bilderna görs om. */
const VRID = -17;

/**
 * Bara plagget i 3D, över hela fönstret på ljus botten: klubbprodukten i sin färg med trycket i sin yta, lätt vridet.
 * Sidan finns för serverns egen webbläsare, som tar 3D-bilden till klubbens mejl här (lib/nwg/trebild.ts) med en
 * signerad adress (`?n=`). Andra ser bara det de får se av bolagets produkter (lib/koppling/bildatkomst.ts).
 * `/newwave/tre/<klubbproduktens id>`
 */
export default async function TreBildSida({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ n?: string | string[] }> }) {
  const [{ id }, { n }] = await Promise.all([params, searchParams]);
  const p = /^[A-Za-z0-9-]{1,60}$/.test(id) ? await getClubProduct(id, null).catch(() => null) : null;
  const nyckel = typeof n === "string" && giltigBildSignatur(n, id) ? n : null;
  if (p && !nyckel && !(await farSeProdukt(new Request(`http://sajten.invalid/newwave/tre/${id}`, { headers: new Headers(await headers()) }), p))) notFound();
  const tre = p ? nwgTre(p) : null;
  if (!tre) notFound();
  // Trycket hämtas av sidan med samma signatur.
  const tryck = nyckel ? tre.tryck.map((t) => ({ ...t, url: `${t.url}?n=${encodeURIComponent(nyckel)}` })) : tre.tryck;
  return (
    <div id="tre-bild" className="fixed inset-0 z-[2147483000] bg-[#F3F2EF]">
      <Plagg3DLat modell={tre.modell} farg={tre.farg} tryck={tryck} vy={tre.vy} vrid={VRID} className="absolute inset-0" />
    </div>
  );
}
