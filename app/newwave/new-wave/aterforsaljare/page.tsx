import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Nyckeltal, RundPil } from "@/components/newwave/shop/MallDelar";
import { hubLive } from "@/lib/newwave/nwHub";
import { BUILDER_STEPS, fmtDay, sek, shopUrl, stepsDone } from "@/lib/newwave/reseller";
import { CURRENT_RESELLER } from "@/lib/newwave/shopState";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Återförsäljare · New Waves dashboard" };

const KOLUMNER = "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_150px_130px_36px]";

export default async function NwResellers() {
  const { resellers } = await hubLive();
  const total = resellers.reduce((s, r) => s + r.nwRevenue, 0);
  const demo = resellers.find((r) => r.id === CURRENT_RESELLER);

  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel="Återförsäljare" />

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-3">
        <Nyckeltal oga="Återförsäljare" varde={String(resellers.length)} />
        <Nyckeltal oga="Live" varde={String(resellers.filter((r) => r.status === "publicerad").length)} />
        <Nyckeltal oga="Till New Wave" varde={sek(total)} className="col-span-2 lg:col-span-1" />
      </div>

      <Kort rubrik="Webbshoppar" slut={<span className="m-antal">{resellers.length}</span>}>
        <div className={`m-rad m-th hidden lg:grid ${KOLUMNER}`}>
          <span>Namn</span>
          <span>Butiken</span>
          <span>Till New Wave</span>
          <span>Läge</span>
          <span />
        </div>
        <ul>
          {resellers.map((r) => {
            const done = stepsDone(r);
            const live = r.status === "publicerad";
            const cls = `m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-3 py-4 ${KOLUMNER}`;
            const innehall = (
              <>
                <div className="flex min-w-0 items-center gap-3">
                  <span className="m-bild h-11 w-[88px] shrink-0 px-2 py-1.5 shadow-[inset_0_0_0_1px_var(--m-line)]">
                    {r.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.logo} alt="" />
                    ) : (
                      <span className="truncate text-[12px] font-semibold">{r.name}</span>
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{r.name}</div>
                    <div className="m-dam truncate">{[r.city, r.website, r.lastAt ? `aktiv ${fmtDay(r.lastAt)}` : ""].filter(Boolean).join(" · ")}</div>
                  </div>
                </div>
                <span className="hidden lg:col-start-4 lg:row-start-1 lg:block">
                  <span className={`m-marke ${live ? "m-gron" : "m-orange"}`}>{live ? "Live" : "Bygger butiken"}</span>
                </span>
                {live ? (
                  <span className="col-start-2 row-start-1 lg:hidden">
                    <RundPil />
                  </span>
                ) : null}
                <div className="col-span-2 min-w-0 lg:col-span-1 lg:col-start-2 lg:row-start-1">
                  <span className={`m-marke mb-2 lg:hidden ${live ? "m-gron" : "m-orange"}`}>{live ? "Live" : "Bygger butiken"}</span>
                  <p className="text-[14px]">
                    {r.products.length} produkter · påslag {r.markup} %
                  </p>
                  {live ? (
                    <p className="m-dam text-[13px]">
                      {r.quotes} offerter · {r.open} öppna · {r.orders} ordrar
                    </p>
                  ) : (
                    <ol className="mt-1.5 grid max-w-[260px] grid-cols-4 gap-1" aria-label={`${r.name}s butiksbyggare`}>
                      {BUILDER_STEPS.map((s) => (
                        <li key={s.id} className="min-w-0" title={s.label}>
                          <span className={`block h-1.5 rounded-full ${done[s.id] ? "bg-[var(--m-accent)]" : "bg-[var(--m-line)]"}`} />
                          <span className="m-dam mt-1 block truncate text-[11.5px]">{s.label}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
                <span className="m-num hidden font-semibold lg:col-start-3 lg:row-start-1 lg:block">{sek(r.nwRevenue)}</span>
                <span className="hidden lg:col-start-5 lg:row-start-1 lg:block">{live ? <RundPil /> : null}</span>
              </>
            );
            return (
              <li key={r.id}>
                {live ? (
                  <Link href={shopUrl(r)} className={`${cls} m-rad-klick`}>
                    {innehall}
                    <span className="sr-only">Öppna webbshoppen</span>
                  </Link>
                ) : (
                  <div className={cls}>{innehall}</div>
                )}
              </li>
            );
          })}
        </ul>
      </Kort>

      {demo ? (
        <p className="m-dam">
          Demon är inloggad som{" "}
          <Link href="/newwave/shop" className="m-lank underline underline-offset-4">
            {demo.name}
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}
