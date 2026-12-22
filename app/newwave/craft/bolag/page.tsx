import type { Metadata } from "next";
import Link from "next/link";
import { BolagetsHalsduk, SparradeOrd } from "@/components/newwave/halsduk/Installning";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { productOptions } from "@/components/poc/craft/catalogOptions";
import { avvaldaProdukter } from "@/lib/bolag/produkter";
import { KANAL_NAMN, KANALER, kanalerPa } from "@/lib/bolag/publicering";
import { halsdukenPa } from "@/lib/halsduk/lage";
import { sparradeOrd } from "@/lib/halsduk/ord";
import { bolagetsNivaer, bolagetsPaket, bolagetsVal } from "@/lib/halsduk/paket";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { klubbarnasNamn } from "@/lib/konto/klubbsok";
import { bolagen, bolagetsKlubbar } from "@/lib/konto/repo";
import { registryClubs } from "@/lib/poc/build";
import { BARA_API_PLAGG } from "@/lib/poc/urval";
import { BolagetsKlubbar, BolagetsProdukter, BolagetsPublicering } from "./Delar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Bolaget · Next Wave" };

/** Det som delas av alla bolag på plattformen: en ändring där gäller för alla. */
const GEMENSAMT = [
  { namn: "Klubbregistret", rad: "Klubbarnas uppgifter, färger och märken", href: "/newwave/craft/register" },
  { namn: "Tryckytorna", rad: "Ytorna och hindren på varje plagg", href: "/newwave/craft/produkter" },
];

/** Bolagets inställningar (krav 10.2, 14.2, 14.5): klubbarna och produkterna det arbetar med, vart det publicerar, och vad som är gemensamt. */
export default async function Bolaget() {
  const v = await behorigPersonal("anvandare", "/newwave/craft/bolag");
  const [alla, ids, produkter, bort, kanaler, register] = await Promise.all([bolagen(), bolagetsKlubbar(v.companyId), productOptions({ bara: "nwg", egna: v.companyId }), avvaldaProdukter(v.companyId), kanalerPa(v.companyId), registryClubs()]);
  const [halsduk, ord, paket, nivaer, val] = await Promise.all([halsdukenPa(v.companyId), sparradeOrd(v.companyId), bolagetsPaket(v.companyId), bolagetsNivaer(v.companyId), bolagetsVal(v.companyId)]);
  const garn = [paket.find((p) => p.id === val.paket)?.namn ?? "Klubbens egna färger", nivaer.find((n) => n.id === val.niva)?.namn].filter(Boolean).join(" · ");
  const namn = await klubbarnasNamn(v.companyId, ids);
  return (
    <div className="m-sida">
      <Sidhuvud oga="Inställningar" titel={alla.find((b) => b.id === v.companyId)?.name ?? "Bolaget"} />
      <BolagetsKlubbar valda={ids.map((id) => namn.get(id) ?? { id, namn: id, ort: "" })} iRegistret={register.length} />
      <BolagetsPublicering rader={KANALER.map((k) => ({ kanal: k, namn: KANAL_NAMN[k], pa: kanaler[k] }))} />
      <BolagetsHalsduk pa={halsduk} alltid={!BARA_API_PLAGG} garn={garn} />
      <SparradeOrd ord={ord} />
      {/* Stickeriets halsduk styrs av brytaren ovanför. Med byggflaggan är den en produkt bland de andra, som förut. */}
      <BolagetsProdukter rader={produkter.filter((p) => !BARA_API_PLAGG || p.kind !== "halsduk" || p.egen).map((p) => ({ sku: p.sku, namn: p.name, foto: p.photo, valbar: !bort.has(p.sku) }))} />
      <Kort rubrik="Gemensamt för alla bolag">
        <ul>
          {GEMENSAMT.map((g) => (
            <li key={g.namn}>
              <Link href={g.href} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px]">
                <span className="min-w-0">
                  <span className="block font-semibold">{g.namn}</span>
                  <span className="m-dam block truncate">{g.rad}</span>
                </span>
                <span className="m-rund" aria-hidden>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Kort>
    </div>
  );
}
