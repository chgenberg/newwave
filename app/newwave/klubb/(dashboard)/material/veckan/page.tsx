import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalActions } from "@/components/newwave/ApprovalActions";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { MaterialTabs } from "@/components/newwave/MaterialTabs";
import { MerchGrid } from "@/components/newwave/MerchGrid";
import { PackView } from "@/components/newwave/PackView";
import { OfficeMail } from "@/components/newwave/PackZip";
import { WeekFlow, WeeklyPick } from "@/components/newwave/WeeklyParts";
import { WeeklyRunner } from "@/components/newwave/WeeklyRunner";
import { ASA_IF as CLUB } from "@/lib/club";
import { copyFor } from "@/lib/copy";
import { ASA_IF, isoWeek, packClub, weeklySignals } from "@/lib/newwave/club";
import { listApprovals, readBrand } from "@/lib/newwave/store";
import { clubTheme } from "@/lib/newwave/theme";
import { Pil, statusMarke } from "../../mall";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: `${ASA_IF.name} · Varje vecka` };

const TZ = "Europe/Stockholm";
const fmtDay = (d: Date) => new Intl.DateTimeFormat("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: TZ }).format(d);

export default async function WeeklyPage() {
  const now = new Date();
  const [brand, approvals] = await Promise.all([readBrand(CLUB.id), listApprovals(CLUB.id)]);
  const theme = clubTheme(brand.palette ?? CLUB.palette);
  const text = copyFor(CLUB);
  const signals = weeklySignals(now);
  const weekly = approvals.filter((a) => a.weekly);
  const current = weekly[0];
  const earlier = weekly.slice(1, 7);
  const sunday = new Date(now.getTime() + ((7 - now.getDay()) % 7) * 86_400_000);
  const monday = new Date(sunday.getTime() + 86_400_000);
  const next = current?.weekly && current.status === "ändring" && current.weekly.picked + 1 < current.weekly.candidates.length ? current.weekly.picked + 1 : null;
  const pack = packClub(ASA_IF, theme);
  const runner = {
    clubId: CLUB.id,
    footer: `${CLUB.name} · Sedan ${CLUB.founded}`,
    primary: theme.primary,
    accent: theme.accent,
    shopName: text.shopName,
    signals,
    loaderLines: text.loaderLines,
    loaderDone: text.loaderDone,
  };

  return (
    <div className="m-sida">
      <Sidhuvud oga="Skapa" titel="Material">
        {current ? <WeeklyRunner {...runner} label="Kör veckans körning nu" ghost /> : null}
      </Sidhuvud>
      <div className="m-verktyg">
        <MaterialTabs active="veckan" pending={current?.status === "väntar"} />
      </div>

      <Kort rubrik="Veckans körning" className="m-upp">
        <div className="px-6 pb-6">
          <WeekFlow status={current?.status ?? null} />
        </div>
        <dl className="m-uppgifter px-6 pb-2">
          <div>
            <dt>Nästa körning</dt>
            <dd>{fmtDay(sunday)} natt</dd>
          </div>
          <div>
            <dt>Mejlet</dt>
            <dd>{fmtDay(monday)} kl. 07.00</dd>
          </div>
          <div>
            <dt>Signaler</dt>
            <dd>{signals.map((s) => s.title.split(" – ")[0]).join(", ") || "säsongen"}</dd>
          </div>
        </dl>
      </Kort>

      {current?.weekly ? (
        <section className="mt-6 grid gap-[14px]">
          <header>
            <p className="m-oga">
              Vecka {current.weekly.week}
              {current.weekly.week === isoWeek(now) ? " · den här veckan" : ""} · {current.occasion}
            </p>
            <h2 className="mt-3 text-[clamp(28px,3vw,38px)] font-extrabold leading-[1.04] tracking-[-0.05em] [overflow-wrap:anywhere]">{current.title}</h2>
            {current.story ? <p className="m-dam mt-3 max-w-[680px] text-[14.5px]">{current.story}</p> : null}
          </header>

          {current.content ? (
            <OfficeMail
              className=""
              agent={CLUB.agent.name}
              sentAt={`Måndag vecka ${current.weekly.week} kl. 07.00`}
              pack={{
                club: pack,
                clubId: CLUB.id,
                slogan: current.title,
                story: current.story,
                occasion: current.occasion,
                week: current.weekly.week,
                content: current.content,
                assets: current.assets ?? null,
                photos: current.photos ?? [],
                products: current.products ?? [],
                printFiles: current.printFiles,
                shopUrl: current.shopUrl ?? pack.website,
              }}
            />
          ) : null}

          <WeeklyPick run={current.weekly} />

          <MerchGrid title={current.title} printUrl={current.previewUrl} art={current.printFiles} products={current.products ?? []} target={{ kind: "approval", clubId: CLUB.id, approvalId: current.id }} />

          {current.content ? (
            <PackView
              club={pack}
              slogan={current.title}
              content={current.content}
              assets={current.assets ?? null}
              photos={current.photos ?? []}
              products={current.products ?? []}
              shopUrl={current.shopUrl}
              printUrl={current.printFiles?.light ?? current.previewUrl}
            />
          ) : null}

          <ApprovalActions clubId={CLUB.id} id={current.id} status={current.status} note={current.note} shopCount={current.shopProducts?.length ?? 0} weekly />
          {next !== null ? (
            <div className="m-kort flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="m-oga-utan">Näst bästa motivet</p>
                <p className="mt-1.5 text-[17px] font-extrabold tracking-[-0.03em] [overflow-wrap:anywhere]">{current.weekly.candidates[next].concept.slogan}</p>
              </div>
              <div className="shrink-0">
                <WeeklyRunner {...runner} label="Ta fram det nu" retry={{ ...current.weekly, next }} />
              </div>
            </div>
          ) : null}
        </section>
      ) : (
        <Kort rubrik="Inget paket den här veckan än" className="m-upp">
          <div className="px-6 pb-6">
            <WeeklyRunner {...runner} label="Kör veckans körning nu" />
          </div>
        </Kort>
      )}

      {earlier.length ? (
        <Kort rubrik="Tidigare veckor" className="mt-6">
          <ul>
            {earlier.map((a) => {
              const st = statusMarke(a.status, true);
              return (
                <li key={a.id}>
                  <Link href={`/newwave/klubb/godkann/${a.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] py-3">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{a.title}</span>
                      <span className="mt-1 flex min-w-0 items-center gap-2">
                        <span className={st.cls}>{st.label}</span>
                        <span className="m-dam truncate">
                          Vecka {a.weekly?.week} · {a.occasion}
                        </span>
                      </span>
                    </span>
                    <Pil />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Kort>
      ) : null}
    </div>
  );
}
