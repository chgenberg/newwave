/* eslint-disable @next/next/no-img-element -- wordmarken ritas per klubb */
import { aktivtBolag } from "@/lib/konto/bolag";
import type { Metadata } from "next";
import Link from "next/link";
import { fmtN } from "@/components/newwave/craft/parts";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { fmtWhen } from "@/components/poc/craft/orderParts";
import { PlanActions } from "@/components/poc/craft/season/PlanActions";
import { Replicate } from "@/components/poc/craft/season/Replicate";
import { wordmarkUrl } from "@/lib/newwave/wordmark/spec";
import { allTemplates } from "@/lib/newwave/wordmark/store";
import { requireRole } from "@/lib/poc/auth";
import { pocCatalog } from "@/lib/poc/catalog";
import { listPlans, type PastDesign, pastDesigns, type PlanStatus, type SeasonPlan, type SeasonRow, seasonRows } from "@/lib/poc/seasons";
import { flodeslage } from "@/lib/halsduk/lage";
import { doldIFlodet } from "@/lib/poc/urval";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Säsonger" };

/** Klubben som wordmarken visas med. */
const SAMPLE = "storvreta-ibk";
const TZ = "Europe/Stockholm";
const fmtDate = (ymd: string) => new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${ymd}T12:00:00Z`));
const daysUntil = (ymd: string, today: string) => Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

const PILL: Record<PlanStatus, string> = { planerad: "m-gra", pågår: "m-gul", publicerad: "m-gron", fel: "m-rod" };
const NATURE: Record<SeasonRow["nature"], string> = { vinter: "Vinter", vår: "Vår", sommar: "Sommar", höst: "Höst" };

function PlanRow({ plan, names, dolda, today }: { plan: SeasonPlan; names: Map<string, string>; dolda: Set<string>; today: string }) {
  const due = plan.status === "planerad" && plan.runAt.slice(0, 10) <= today;
  const produkter = plan.skus.filter((s) => !dolda.has(s)).map((s) => names.get(s) ?? s).join(", ");
  return (
    <li className="m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-2 py-3.5">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="font-semibold">{plan.designName}</span>
          <span className={`m-marke ${PILL[plan.status]}`}>{plan.status.charAt(0).toUpperCase() + plan.status.slice(1)}</span>
          {plan.seasonLabel ? <span className="m-dam">{plan.seasonLabel}</span> : null}
        </p>
        <div className="m-dam mt-0.5 truncate" title={produkter}>
          {plan.status === "publicerad" ? `Publicerad ${fmtWhen(plan.doneAt ?? plan.updatedAt)}` : `Publiceras ${fmtWhen(plan.runAt)}${due ? " – dagen har kommit" : ""}`} · {fmtN(plan.clubIds.length)} {plan.clubIds.length === 1 ? "klubb" : "klubbar"} · {produkter}
          {plan.content ? " · med mejlutkast" : ""}
        </div>
        {plan.result && (plan.status === "publicerad" || plan.result.published) ? (
          <p className="mt-0.5 text-[13.5px]">
            {fmtN(plan.result.published)} produkter i {fmtN(plan.result.clubs)} klubbshoppar
            {plan.content ? (
              <>
                {" · "}
                <Link href={`/newwave/craft/utskick?design=${encodeURIComponent(plan.designId)}`} className="m-lank text-[13.5px] underline underline-offset-4">
                  {fmtN(plan.result.drafts)} mejlutkast
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
        {plan.error ? <p className="m-fel mt-0.5">{plan.error}</p> : null}
      </div>
      <PlanActions id={plan.id} canRun={plan.status === "planerad" || plan.status === "fel"} canDelete={plan.status === "planerad" || plan.status === "fel"} />
    </li>
  );
}

export default async function CraftSeasons() {
  await requireRole("craft", "/newwave/craft/sasonger");
  const bolag = await aktivtBolag("/newwave/craft/sasonger");
  const now = new Date();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(now);
  let failed = false;
  let plans: SeasonPlan[] = [];
  let past: PastDesign[] = [];
  const lage = await flodeslage(bolag);
  const [rows, templates] = await Promise.all([seasonRows(now, undefined, lage), allTemplates()]);
  try {
    [plans, past] = await Promise.all([listPlans(bolag), pastDesigns(bolag)]);
  } catch (e) {
    console.error("craft/sasonger", e instanceof Error ? e.message : e);
    failed = true;
  }
  const names = new Map(pocCatalog().map((p) => [p.sku, p.name.replace(/^Craft\s+/i, "")]));
  // Det som är dolt i flödet (halsduken) skapas inte av en plan och skrivs inte ut i planens rad.
  const dolda = new Set(pocCatalog().filter((p) => doldIFlodet(p, lage)).map((p) => p.sku));
  // "Replikera förra säsongen" erbjuder samma produkter som klubbkollektionen: New Waves blankplagg när sortimentet är
  // hämtat (aldrig platshållarna då), och inget som är dolt i flödet just nu (lib/poc/urval.ts).
  const nwgFinns = pocCatalog().some((p) => p.source === "nwg");
  const offered = pocCatalog()
    .filter((p) => !doldIFlodet(p, lage) && (p.source === "egen" ? p.bolag === bolag : !nwgFinns || p.source === "nwg" || p.kind === "halsduk"))
    .map((p) => ({ sku: p.sku, name: names.get(p.sku) ?? p.name }));
  const shownTemplates = templates.filter((t) => !t.hidden && t.style !== "Rygg").map((t) => ({ id: t.id, name: t.name }));
  // En sparad halsduk är en färdig produkt för en klubb: den görs inte om till en ny säsong.
  const sources = past.filter((d) => !d.halsduk).map((d) => ({ id: d.id, name: d.name, type: d.type, template: d.template, clubIds: d.clubIds, skus: d.skus, season: d.season }));
  const open = plans.filter((p) => p.status !== "publicerad");
  const doneList = plans.filter((p) => p.status === "publicerad").slice(0, 8);

  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel="Säsonger" />

      {failed ? (
        <p role="alert" className="m-fel">
          Planerna gick inte att läsa just nu.
        </p>
      ) : null}

      {open.length || doneList.length ? (
        <Kort rubrik="Planerad publicering" slut={open.length ? <span className="m-antal">{open.length}</span> : null}>
          <ul>
            {[...open, ...doneList].map((plan) => (
              <PlanRow key={plan.id} plan={plan} names={names} dolda={dolda} today={today} />
            ))}
          </ul>
        </Kort>
      ) : null}

      <Kort rubrik="Kommande">
        <ul>
          {rows.map((r) => {
            const days = daysUntil(r.date, today);
            return (
              <li key={r.id} className="m-rad grid-cols-[minmax(0,1fr)] gap-x-5 gap-y-3 py-4 md:grid-cols-[72px_minmax(0,1fr)_auto]">
                <span className="m-bild hidden aspect-square w-[72px] grid-rows-1 p-2 md:grid" aria-hidden>
                  <img src={wordmarkUrl({ template: r.template, icon: true, ornament: true }, SAMPLE, "light", 480)} alt="" loading="lazy" />
                </span>
                <div className="min-w-0">
                  <p className="m-oga-utan">
                    {fmtDate(r.date)} · {days <= 0 ? "nu" : days === 1 ? "i morgon" : `om ${days} dagar`} · {NATURE[r.nature]}
                  </p>
                  <h3 className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1" title={r.brief || undefined}>
                    <span className="m-rubrik2">{r.label}</span>
                    <span className={`m-marke ${r.kind === "egen" ? "m-lila" : "m-gra"}`}>{r.kind === "egen" ? "Crafts säsong" : "Kampanjkalendern"}</span>
                  </h3>
                  <p className="mt-0.5 text-[14px]">{r.hook}</p>
                  <p className="m-dam mt-1">
                    {r.skus.map((s) => names.get(s) ?? s).join(" · ")} · Wordmark: {r.templateName}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 md:justify-end">
                  <Link href={r.href} className="m-knapp m-liten">
                    Skapa kollektion
                  </Link>
                  <Replicate season={{ id: r.id, key: r.key, label: r.label, date: r.date, name: r.name, template: r.template, skus: r.skus }} sources={sources} templates={shownTemplates} products={offered} today={today} />
                </div>
              </li>
            );
          })}
        </ul>
      </Kort>
    </div>
  );
}
