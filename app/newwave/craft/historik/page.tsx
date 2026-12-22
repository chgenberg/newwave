import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { aiDetaljText, detaljText } from "@/lib/historik/detalj";
import { historiknycklar } from "@/lib/historik/nycklar";
import { lasPeriod } from "@/lib/historik/period";
import { type AiRad, aiAnvandning, historik, type HistorikRad } from "@/lib/historik/rader";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { klubbarnasNamn } from "@/lib/konto/klubbsok";
import { SITE } from "@/lib/newwave/site";
import { Nycklar } from "./Nycklar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Historik · Next Wave" };

const SIDA = "/newwave/craft/historik";
const PER_SIDA = 50;
const tid = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const en = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

type Fraga = { visa?: string | string[]; fran?: string | string[]; till?: string | string[]; efter?: string | string[] };

/**
 * Bolagets historik (leverantörssvaret 5.6, AI-riktlinjerna §12): vem som gjorde vad, och varje gång AI användes, för
 * en vald period. Härifrån hämtas revisionsunderlaget, och administratören skapar läsnycklarna till API:et. Den
 * gemensamma inloggningen läser och hämtar, men skapar inga nycklar.
 */
export default async function Historik({ searchParams }: { searchParams: Promise<Fraga> }) {
  const v = await behorigPersonal("anvandare", SIDA);
  const p = await searchParams;
  const ai = p.visa === "ai";
  const [fran, till] = [en(p.fran), en(p.till)].map((d) => (DATUM.test(d) ? d : ""));
  const period = lasPeriod(new URLSearchParams({ fran, till }));
  const fel = "fel" in period ? period.fel : null;
  const val = { ...("fel" in period ? {} : period), efter: en(p.efter) || null, max: PER_SIDA, ordning: "nyast" as const };
  const [svar, nycklar] = await Promise.all([fel ? { rader: [], fler: false } : ai ? aiAnvandning(v.companyId, val) : historik(v.companyId, val), v.roll ? historiknycklar(v.companyId) : null]);
  const rader = svar.rader as (HistorikRad | AiRad)[];
  const namn = await klubbarnasNamn(v.companyId, rader.flatMap((r) => (r.klubb ? [r.klubb] : [])));
  const klubb = (id: string | null) => (id ? (namn.get(id)?.namn ?? id) : null);
  const adress = (andra: Record<string, string>, bas = SIDA) => {
    const q = new URLSearchParams(Object.entries({ visa: ai ? "ai" : "", fran, till, ...andra }).filter(([, x]) => x));
    return `${bas}${q.size ? `?${q}` : ""}`;
  };

  return (
    <div className="m-sida">
      <Sidhuvud oga="Inställningar" titel="Historik">
        {nycklar ? <Nycklar nycklar={nycklar} adress={`${SITE}/api/v1/historik`} /> : null}
        <a className="m-knapp" href={adress({ visa: "" }, "/api/v1/craft/revision")} download data-revision>
          Ladda ner allt
        </a>
      </Sidhuvud>

      <div className="m-verktyg">
        <nav className="m-filter" aria-label="Visa">
          <Link href={adress({ visa: "" })} aria-current={!ai ? "page" : undefined}>
            Händelser
          </Link>
          <Link href={adress({ visa: "ai" })} aria-current={ai ? "page" : undefined}>
            AI
          </Link>
        </nav>
        <form action={SIDA} className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
          {ai ? <input type="hidden" name="visa" value="ai" /> : null}
          <input type="date" name="fran" defaultValue={fran} aria-label="Från" className="m-in w-auto min-w-[160px] flex-1 sm:w-[160px] sm:flex-none" />
          <input type="date" name="till" defaultValue={till} aria-label="Till" className="m-in w-auto min-w-[160px] flex-1 sm:w-[160px] sm:flex-none" />
          <button type="submit" className="m-knapp-tyst">
            Visa
          </button>
        </form>
      </div>

      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : (
        <Kort>
          {rader.length ? (
            <ul data-historik={ai ? "ai" : "handelser"}>{ai ? (rader as AiRad[]).map((r) => <AiListrad key={r.id} r={r} klubb={klubb(r.klubb)} />) : (rader as HistorikRad[]).map((r) => <Listrad key={r.id} r={r} klubb={klubb(r.klubb)} />)}</ul>
          ) : (
            <p className="m-tomt">{ai ? "AI har inte använts." : "Inga händelser."}</p>
          )}
          {svar.fler || val.efter ? (
            <div className="flex flex-wrap gap-2 border-t border-[var(--m-line)] px-6 py-4">
              {val.efter ? (
                <Link className="m-knapp-tyst m-liten" href={adress({})}>
                  Nyast
                </Link>
              ) : null}
              {svar.fler ? (
                <Link className="m-knapp-tyst m-liten" href={adress({ efter: rader[rader.length - 1].markor })}>
                  Äldre
                </Link>
              ) : null}
            </div>
          ) : null}
        </Kort>
      )}
    </div>
  );
}

const RAD = "m-rad min-h-[56px] grid-cols-[minmax(0,1fr)] gap-y-0.5 py-2.5 sm:grid-cols-[118px_minmax(0,1fr)]";
const stor = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Listrad({ r, klubb }: { r: HistorikRad; klubb: string | null }) {
  const mer = [r.typ === "design" ? r.vem : null, klubb, detaljText(r)].filter(Boolean).join(" · ");
  return (
    <li className={RAD}>
      <span className="m-dam text-[12.5px] tabular-nums">{tid(r.at)}</span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="font-semibold">{r.typ === "design" ? r.text : stor(`${r.vem} ${r.text}`)}</span>
          {r.ai ? <span className="m-marke m-lila">AI · {r.ai.modell}</span> : null}
        </span>
        {mer ? <span className="m-dam block text-[12.5px] [overflow-wrap:anywhere]">{mer}</span> : null}
      </span>
    </li>
  );
}

function AiListrad({ r, klubb }: { r: AiRad; klubb: string | null }) {
  return (
    <li className={RAD}>
      <span className="m-dam text-[12.5px] tabular-nums">{tid(r.at)}</span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="font-semibold">{r.namn}</span>
          {r.antal > 1 ? <span className="m-antal">{r.antal}</span> : null}
          {r.utfall === "klart" ? null : <span className={`m-marke ${r.utfall === "fel" ? "m-rod" : ""}`}>{r.utfallText}</span>}
          {r.godkandAt ? <span className="m-marke m-gron">Godkänt{r.godkandAv ? ` av ${r.godkandAv}` : ""}</span> : null}
        </span>
        <span className="m-dam block text-[12.5px] [overflow-wrap:anywhere]">{[r.harledd && r.vem === "Okänd" ? null : r.vem, klubb, aiDetaljText(r), r.modell].filter(Boolean).join(" · ")}</span>
      </span>
    </li>
  );
}
