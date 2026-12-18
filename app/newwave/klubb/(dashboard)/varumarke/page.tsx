import type { Metadata } from "next";
import { BrandColors } from "@/components/newwave/BrandColors";
import { BrandScan } from "@/components/newwave/BrandScan";
import { ClubRules } from "@/components/newwave/ClubRules";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { ASA_IF as CLUB } from "@/lib/club";
import { copyFor } from "@/lib/copy";
import { ASA_IF } from "@/lib/newwave/club";
import { readCraftRules } from "@/lib/newwave/craftState";
import { readBrand } from "@/lib/newwave/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: `${ASA_IF.name} · Varumärke` };

const VARIANTS = [
  { file: "skold-farg.png", label: "Fullfärg", bg: "" },
  { file: "skold-svart.png", label: "Svart", bg: "" },
  { file: "skold-vit.png", label: "Vit", bg: "bg-[var(--club)]" },
];

export default async function BrandPage() {
  const [brand, craft] = await Promise.all([readBrand(CLUB.id), readCraftRules()]);
  return (
    <div className="m-sida">
      <Sidhuvud oga="Inställningar" titel="Varumärke" />

      <Kort rubrik="Klubbmärke" className="m-upp">
        <ul className="grid grid-cols-3 gap-[10px] px-4 pb-4 sm:gap-[14px] sm:px-6 sm:pb-6">
          {VARIANTS.map((v) => (
            <li key={v.file} className="min-w-0">
              <div className={`m-bild aspect-square w-full p-[14%] shadow-[inset_0_0_0_1px_var(--m-line)] ${v.bg}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/v1/brand/${CLUB.id}/${v.file}`} alt={`${CLUB.name} ${v.label.toLowerCase()}`} />
              </div>
              <div className="m-oga-utan mt-3 truncate">{v.label}</div>
            </li>
          ))}
        </ul>
      </Kort>

      <div className="grid gap-[14px] md:grid-cols-2">
        <BrandColors clubId={CLUB.id} original={CLUB.palette} saved={brand.palette} />
        <Kort rubrik="Typsnitt" className="self-start">
          <ul>
            <li className="m-rad grid-cols-[minmax(0,1fr)] gap-1 py-4">
              <span className="nw-club-heading text-[26px] leading-none text-[var(--club)]">Oswald</span>
              <span className="m-dam">Rubriker, slogans och tryck</span>
            </li>
            <li className="m-rad grid-cols-[minmax(0,1fr)] gap-1 py-4">
              <span className="text-[20px] font-semibold leading-none" style={{ fontFamily: '"Open Sans", var(--font-inter), sans-serif' }}>
                Open Sans
              </span>
              <span className="m-dam">Brödtext på webb och i nyhetsbrev</span>
            </li>
          </ul>
        </Kort>
      </div>

      <BrandScan clubId={CLUB.id} site={new URL(CLUB.sources.website).host} defaultTone={CLUB.tone} initial={brand} loaderLines={copyFor(CLUB).loaderLines} loaderDone={copyFor(CLUB).loaderDone} />

      <ClubRules clubId={CLUB.id} base={CLUB.rules} craft={craft.rules} initial={brand.ownRules ?? []} />
    </div>
  );
}
