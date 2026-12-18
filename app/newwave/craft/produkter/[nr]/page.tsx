import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { behorig } from "@/lib/konto/atkomst";
import { nwgFotoUrl, nwgRadata } from "@/lib/nwg/bas";
import { laddaPlaggAdmin, plaggAdmin, ZON_ID, ZON_NAMN, ZON_VY } from "@/lib/nwg/plaggAdmin";
import { nwgPlagg } from "@/lib/nwg/sortiment";
import type { Vinkel } from "@/lib/nwg/types";
import { PlaggVerktyg } from "./PlaggVerktyg";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Produkt · Next Wave" };

/** Ett plagg i New Waves sortiment: ytorna och hindren ritas på plaggets eget foto, och måtten anges i cm (krav 5.3). */
export default async function Plagg({ params }: { params: Promise<{ nr: string }> }) {
  const { nr } = await params;
  await behorig("anvandare", `/newwave/craft/produkter/${nr}`);
  await laddaPlaggAdmin();
  const p = nwgPlagg(nr);
  if (!p) notFound();
  // Färgen med flest vyer fotograferade.
  const farg = [...p.farger].sort((a, b) => Object.keys(b.bilder).length - Object.keys(a.bilder).length)[0];
  if (!farg) notFound();
  const vyer = (["fram", "bak", "vanster", "hoger"] as Vinkel[]).filter((v) => farg.bilder[v]).map((v) => ({ vy: v, url: nwgFotoUrl(nr, farg.kod, v, 1200), ruta: farg.bilder[v]!.ruta, bredd: farg.bilder[v]!.bredd, hojd: farg.bilder[v]!.hojd, rek: farg.bilder[v]!.yta ?? null }));
  const d = nwgRadata(nr);
  return (
    <PlaggVerktyg
      nr={nr}
      namn={p.namn}
      oga={<Link href="/newwave/craft/produkter">Produkter</Link>}
      vyer={vyer}
      start={d ? { breddCm: d.breddCm ?? 0, hojdCm: d.hojdCm ?? 0, zoner: d.zoner.filter((z) => (ZON_ID as readonly string[]).includes(z.id)).map((z) => ({ id: z.id, x: z.x, y: z.y, w: z.w, h: z.h, breddCm: z.breddCm ?? 0, hojdCm: z.hojdCm ?? 0, ...(z.snorenOvanpa ? { snorenOvanpa: true } : {}) })), hinder: d.hinder } : null}
      egna={Boolean(plaggAdmin()[nr])}
      zonId={ZON_ID.map((id) => ({ id, namn: ZON_NAMN[id], vy: ZON_VY[id] }))}
    />
  );
}
