import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { fmtN } from "@/components/newwave/craft/parts";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Granskning, type GranskningRad } from "@/components/poc/craft/content/Granskning";
import { markningFor } from "@/lib/ai/bolag";
import { aktivtBolag } from "@/lib/konto/bolag";
import { requireRole } from "@/lib/poc/auth";
import { type ContentDraft, listDrafts, MEDIA_FORMAT, isMediaKind } from "@/lib/poc/content";
import { filmLage } from "@/lib/poc/film";
import { aiAttGodkanna, godkannandenFor, utanAttVisas } from "@/lib/poc/material";
import { type BasFormat, FORMAT_NAMN, GODKANN_FORMAT, type GodkannFormat, lasAiBildFormat } from "@/lib/poc/materialFormat";
import { materialRutor } from "@/lib/poc/materialVy";
import type { Stamplar } from "@/lib/poc/stampel";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Craft · Granska" };

/** Så många rutor visas åt gången: det som godkänns ska hinna ses. */
const PER_SIDA = 24;

type Visa = "ai" | BasFormat;
const NAMN = (v: Visa) => (v === "ai" ? "AI-bilder" : isMediaKind(v) ? MEDIA_FORMAT[v].namn : FORMAT_NAMN[v]!);

/** Det som väntar i ett utkast, för vyn: AI-bilderna, eller ett format. Filmen räknas bara när den är gjord. */
const vantarI = (visa: Visa, s: Stamplar, godkant: Map<GodkannFormat, string> | undefined, film: boolean): GodkannFormat[] =>
  (visa === "ai" ? [...s.format.keys()].filter((f) => lasAiBildFormat(f)) : visa === "film" && !film ? [] : [visa]).filter((f) => !godkant?.has(f));

/** Alla klubbars material i en design att titta på och godkänna, ett slag i taget (krav 8.4). Bara det som väntar visas, de som inte är skickade först. */
export default async function Granska({ searchParams }: { searchParams: Promise<{ design?: string; visa?: string }> }) {
  const p = await searchParams;
  const design = /^[a-z0-9-]{1,40}$/.test(p.design ?? "") ? p.design! : null;
  if (!design) redirect("/newwave/craft/utskick");
  const har = `/newwave/craft/utskick/granska?design=${design}`;
  await requireRole("craft", har);
  const bolag = await aktivtBolag(har);
  const drafts = (await listDrafts({ designId: design, bolag, limit: 5000 })).sort((a, b) => Number(a.status === "skickat") - Number(b.status === "skickat") || a.clubName.localeCompare(b.clubName, "sv"));
  if (!drafts.length) redirect("/newwave/craft/utskick");
  const [{ godkant, stamplar }, markning, filmer] = await Promise.all([
    godkannandenFor(drafts),
    markningFor(bolag),
    (async () => {
      const ut = new Set<string>();
      for (let i = 0; i < drafts.length; i += 50) await Promise.all(drafts.slice(i, i + 50).map(async (d) => (await filmLage(d).catch(() => null))?.finns && ut.add(d.id)));
      return ut;
    })(),
  ]);
  const vantar = (visa: Visa) => drafts.flatMap((draft) => vantarI(visa, stamplar.get(draft.id)!, godkant.get(draft.id), filmer.has(draft.id)).map((format) => ({ draft, format })));
  const alla: Visa[] = ["ai", ...GODKANN_FORMAT];
  const antal = new Map(alla.map((v) => [v, vantar(v).length]));
  const visa = alla.find((v) => v === p.visa) ?? alla.find((v) => antal.get(v)) ?? "ai";
  const kvar = vantar(visa);
  const sidan = kvar.slice(0, PER_SIDA);
  const rutor = new Map(await Promise.all([...new Set(sidan.map((x) => x.draft))].map(async (d) => [d.id, await materialRutor(d, stamplar.get(d.id)!)] as const)));
  const rader = sidan.flatMap(({ draft, format }): GranskningRad[] => {
    const ruta = rutor.get(draft.id)!.find((r) => r.format === format);
    return ruta ? [{ id: draft.id, klubb: draft.clubName, ruta, ...textFor(visa, draft) }] : [];
  });
  // AI-innehåll godkänns bara när det visats. Resten går att godkänna för alla klubbar på en gång.
  const utanAi = visa === "ai" ? 0 : kvar.filter(({ draft: d }) => utanAttVisas(visa, d, aiAttGodkanna(d, stamplar.get(d.id)!).filter((f) => !godkant.get(d.id)?.has(f)))).length;

  return (
    <div className="m-sida">
      <Sidhuvud oga={<Link href={`/newwave/craft/utskick?design=${design}`}>Utskick · {drafts[0].designName}</Link>} titel="Granska" />
      <nav className="m-filter max-w-full overflow-x-auto" aria-label="Material">
        {alla
          .filter((v) => antal.get(v) || v === visa)
          .map((v) => (
            <Link key={v} href={`${har}&visa=${v}`} aria-current={v === visa ? "page" : undefined}>
              {NAMN(v)} <small>{fmtN(antal.get(v)!)}</small>
            </Link>
          ))}
      </nav>
      {rader.length ? (
        <Granskning key={`${visa}:${rader.map((r) => r.ruta.stampel).join()}`} designId={design} visa={visa} rader={rader} kvar={kvar.length} forAlla={utanAi > sidan.length ? utanAi : 0} markning={markning} />
      ) : (
        <Kort>
          <p className="m-tomt border-t-0">Allt är godkänt.</p>
        </Kort>
      )}
    </div>
  );
}

const textFor = (visa: Visa, d: ContentDraft) =>
  visa === "texter"
    ? { text: [["Instagram", d.texts.instagram], ["Facebook", d.texts.facebook], ["Nyhetsbrev", `${d.texts.newsletter.subject}\n\n${d.texts.newsletter.body}`]] as [string, string][] }
    : visa === "nyhetsbrev"
      ? { text: [[d.texts.newsletter.subject, d.texts.newsletter.body]] as [string, string][] }
      : {};
