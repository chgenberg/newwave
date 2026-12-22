import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import { notFound } from "next/navigation";
import sharp from "sharp";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Generator } from "@/components/newwave/halsduk/Generator";
import type { StudioUtkast } from "@/components/ScarfStudio";
import { flodeslage } from "@/lib/halsduk/lage";
import { halsduken } from "@/lib/halsduk/lager";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { scarfClub } from "@/lib/scarfClub";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Rita en halsduk · Next Wave" };

// Generatorns egna typsnitt (app/halsduk/page.tsx).
const anton = localFont({ src: "../../../../fonts/anton.woff2", weight: "400" });
const bebas = localFont({ src: "../../../../fonts/bebas-neue.woff2", weight: "400" });
const caveat = localFont({ src: "../../../../fonts/caveat.woff2", weight: "700" });

const SIDA = "/newwave/craft/halsdukar";

/** Halsduksgeneratorn i dashboarden: en ny halsduk för en klubb (`?klubb=`), eller en sparad som öppnas igen (`?id=`). */
export default async function Sida({ searchParams }: { searchParams: Promise<{ klubb?: string | string[]; id?: string | string[] }> }) {
  const v = await behorigPersonal("design", SIDA);
  if (!(await flodeslage(v.companyId)).halsduk) notFound();
  const p = await searchParams;
  const id = typeof p.id === "string" ? p.id : "";
  const sparad = id ? await halsduken(id, v.companyId) : null;
  if (id && sparad?.data.sort !== "studio") notFound();
  const reg = typeof p.klubb === "string" && /^[a-z0-9-]{1,80}$/.test(p.klubb) ? p.klubb : "";
  if (!sparad && (!reg || !(await tillatnaKlubbar(v.companyId, [reg])).length)) notFound();
  const ref = sparad?.klubb ?? `reg:${reg}`;
  const funnen = await scarfClub(ref);
  if (!funnen) notFound();
  // Märket som stickas (det skarpa vektormärket när klubben har ett), i den storlek generatorn behöver.
  const crestUrl = funnen.crest ? `data:image/png;base64,${(await sharp(funnen.crest).resize(600, 600, { fit: "inside", withoutEnlargement: true }).png().toBuffer()).toString("base64")}` : funnen.crestUrl;
  const data = sparad?.data.sort === "studio" ? sparad.data : null;
  const utkast = data?.utkast as StudioUtkast | undefined;
  return (
    <div className="m-sida">
      <Sidhuvud oga={<Link href={SIDA}>Halsdukar</Link>} titel={funnen.club.name} />
      <Generator
        fonts={{ block: anton.style.fontFamily, tall: bebas.style.fontFamily, script: caveat.style.fontFamily }}
        klubb={ref}
        club={funnen.club}
        crestUrl={crestUrl}
        {...(sparad && data && utkast ? { sparad: { id: sparad.id, namn: sparad.namn, version: sparad.version, start: { palette: data.palette, utkast } } } : {})}
      />
    </div>
  );
}
