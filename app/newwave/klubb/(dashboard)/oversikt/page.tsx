import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { CountUp } from "@/components/newwave/motion/Motion";
import { listProducts } from "@/lib/intersport";
import { ASA_IF, clubOccasions, occasionStatus } from "@/lib/newwave/club";
import { listApprovals } from "@/lib/newwave/store";
import { Pil, statusMarke, Tal } from "../mall";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: `${ASA_IF.name} · Klubbens dashboard` };

const TZ = "Europe/Stockholm";
const fmtDay = (iso: string) =>
  new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", timeZone: TZ }).format(new Date(`${iso}T12:00:00Z`));
const idag = (now: Date) => new Intl.DateTimeFormat("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: TZ }).format(now);

const ORD = ["Inga", "En", "Två", "Tre", "Fyra", "Fem", "Sex", "Sju", "Åtta", "Nio", "Tio"];

/** Kalenderns lägen som mallens märken. */
const TON: Record<"dark" | "mid" | "light", string> = { dark: "m-marke m-gron", mid: "m-marke m-bla", light: "m-marke m-gra" };

export default async function ClubDashboard() {
  const now = new Date();
  const [approvals, products] = await Promise.all([listApprovals(ASA_IF.id), listProducts(ASA_IF.id)]);
  const pending = approvals.filter((a) => a.status === "väntar");
  const weekly = approvals.find((a) => a.weekly);
  const occasions = clubOccasions(now, 90);
  const next = occasions[0];
  const n = pending.length;
  const veckan = weekly ? statusMarke(weekly.status, true) : null;

  return (
    <div className="m-sida">
      <Sidhuvud
        oga={idag(now)}
        titel={
          n ? (
            <>
              {ORD[n] ?? n} {n === 1 ? "sak" : "saker"} <em>väntar på er.</em>
            </>
          ) : (
            <>
              Allt är <em>godkänt.</em>
            </>
          )
        }
      />

      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-[14px]">
          <Link href="/newwave/klubb/material/veckan" className="m-stor m-kort-lyft m-upp group grid min-h-[220px] grid-cols-[minmax(0,1fr)_auto] gap-5 p-6">
            <div className="flex min-w-0 flex-col">
              <p className="m-oga before:bg-[var(--club-accent,var(--m-accent))]">{weekly?.weekly ? `Vecka ${weekly.weekly.week} · varje vecka` : "Varje vecka"}</p>
              <p className="mt-5 line-clamp-3 text-[30px] font-extrabold leading-[1.02] tracking-[-0.045em] [overflow-wrap:anywhere]">{weekly ? weekly.title : "Veckans paket"}</p>
              <div className="mt-auto flex items-center gap-3 pt-5">
                {veckan ? <span className={veckan.cls}>{veckan.label}</span> : <span className="m-dam">Nästa körning söndag natt</span>}
              </div>
            </div>
            {weekly?.assets ? (
              <span className="m-bild aspect-[4/5] w-[92px] self-start sm:w-[112px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={weekly.assets.feed} alt="" />
              </span>
            ) : null}
          </Link>
          <div className="grid grid-cols-2 gap-[14px]">
            <Tal oga="Nästa" under={next?.title} i={1}>
              {next?.date ? fmtDay(next.date) : "–"}
            </Tal>
            <Tal oga="I butiken" href="/newwave/klubb/webshop" i={2}>
              <CountUp value={String(products.length)} />
            </Tal>
          </div>
        </div>

        <Kort rubrik="Att godkänna" slut={n ? <span className="m-antal">{n}</span> : null} className="m-upp self-start">
          {approvals.length ? (
            <ul>
              {approvals.slice(0, 8).map((a) => {
                const s = statusMarke(a.status);
                return (
                  <li key={a.id}>
                    <Link href={`/newwave/klubb/godkann/${a.id}`} className="m-rad m-rad-klick grid-cols-[8px_minmax(0,1fr)_36px] py-3">
                      {a.status === "väntar" ? <span className="m-prick" aria-hidden /> : <span />}
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{a.title}</span>
                        <span className="mt-1 flex min-w-0 items-center gap-2">
                          <span className={s.cls}>{s.label}</span>
                          <span className="m-dam truncate">
                            {a.kind} · {a.occasion}
                          </span>
                        </span>
                      </span>
                      <Pil />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="m-tomt">Inget väntar.</p>
          )}
        </Kort>
      </div>

      <Kort rubrik="Kalender" slut={<span className="m-dam">90 dagar</span>} className="m-upp">
        {occasions.length ? (
          <ul>
            {occasions.map((o) => {
              const status = occasionStatus(o);
              return (
                <li key={o.id}>
                  <Link href={`/newwave/klubb/material?tillfalle=${encodeURIComponent(o.id)}`} className="m-rad m-rad-klick grid-cols-[64px_minmax(0,1fr)_36px] sm:grid-cols-[72px_minmax(0,1fr)_auto_36px]">
                    <span className="text-[14px] font-semibold">{o.date ? fmtDay(o.date) : ""}</span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{o.title}</span>
                      <span className="m-dam block truncate">{o.detail}</span>
                    </span>
                    <span className={`${TON[status.tone]} hidden sm:inline-flex`}>{status.label}</span>
                    <Pil />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-tomt">Inga tillfällen de närmaste 90 dagarna.</p>
        )}
      </Kort>
    </div>
  );
}
