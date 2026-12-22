import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Nyckeltal } from "@/components/newwave/shop/MallDelar";
import { hubLive } from "@/lib/newwave/nwHub";
import { sek } from "@/lib/newwave/reseller";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Klubbar · New Waves dashboard" };

const STATUS = { aktiv: "Aktiv", lugn: "Lugn", inaktiv: "Inaktiv" } as const;
const MARKE = { aktiv: "m-gron", lugn: "m-gul", inaktiv: "m-gra" } as const;

const KOLUMNER = "md:grid-cols-[minmax(0,1fr)_100px_110px_130px_90px_120px]";

export default async function NwClubs() {
  const { clubs } = await hubLive();
  const sorted = [...clubs].sort((a, b) => b.stats.sold - a.stats.sold);
  const sold = clubs.reduce((s, c) => s + c.stats.sold, 0);
  const inShop = clubs.reduce((s, c) => s + c.stats.inShop, 0);

  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel="Klubbar">
        <Link href="/newwave/craft" className="m-knapp-tyst">
          Crafts dashboard
        </Link>
      </Sidhuvud>

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-3">
        <Nyckeltal oga="Sålda plagg" varde={sold.toLocaleString("sv-SE")} className="col-span-2 lg:col-span-1" />
        <Nyckeltal oga="I klubbutikerna" varde={String(inShop)} />
        <Nyckeltal oga="Klubbar" varde={String(clubs.length)} />
      </div>

      <Kort rubrik="Klubbar" slut={<span className="m-antal">{clubs.length}</span>}>
        <div className={`m-rad m-th hidden md:grid ${KOLUMNER}`}>
          <span>Klubb</span>
          <span>Läge</span>
          <span>I butiken</span>
          <span>Granskning</span>
          <span className="text-right">Sålt</span>
          <span className="text-right">Intäkt</span>
        </div>
        <ul>
          {sorted.map((c) => (
            <li key={c.id} className={`m-rad grid-cols-[minmax(0,1fr)_auto] py-3 ${KOLUMNER}`}>
              <div className="flex min-w-0 items-center gap-3">
                <span className="m-bild grid-rows-1 h-11 w-11 shrink-0 p-1.5 shadow-[inset_0_0_0_1px_var(--m-line)]">
                  {c.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.logo} alt="" />
                  ) : (
                    <span className="text-[12px] font-bold">{c.name.slice(0, 2)}</span>
                  )}
                </span>
                <div className="min-w-0">
                  <div className="truncate font-semibold">{c.name}</div>
                  <div className="m-dam truncate md:hidden">
                    {STATUS[c.status]} · {c.stats.inShop} i butiken · {c.stats.queue ? `${c.stats.queue} i granskning` : "inget i granskning"}
                  </div>
                </div>
              </div>
              <span className="hidden md:block">
                <span className={`m-marke ${MARKE[c.status]}`}>{STATUS[c.status]}</span>
              </span>
              <span className="m-num m-dam hidden md:block">{c.stats.inShop}</span>
              <span className="m-dam hidden md:block">{c.stats.queue ? `${c.stats.queue} väntar` : "–"}</span>
              <span className="m-num text-right font-semibold max-md:hidden">{c.stats.sold} st</span>
              <span className="text-right">
                <span className="m-num block text-[14px] md:font-normal">{sek(c.stats.revenue)}</span>
                <span className="m-dam block text-[12.5px] md:hidden">{c.stats.sold} st</span>
              </span>
            </li>
          ))}
        </ul>
      </Kort>
    </div>
  );
}
