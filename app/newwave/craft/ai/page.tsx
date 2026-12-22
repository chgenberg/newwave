import type { Metadata } from "next";
import { Fragment } from "react";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { anmalningar, ANMALAN_SIDOR, egenAiKontakt, markningFor } from "@/lib/ai/bolag";
import { AI_FUNKTIONSLISTA, AI_LEVERANTOR, AI_RISK, type AiFunktion, aiUppgift } from "@/lib/ai/funktioner";
import { aiLage } from "@/lib/ai/lage";
import { aiSumma } from "@/lib/historik/rader";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { nwgMiljo } from "@/lib/miljo";
import { MODELS } from "@/lib/newwave/derby";
import { IMAGE_MODEL, TEXT_MODEL } from "@/lib/openai";
import { REWRITE_MODEL } from "@/lib/poc/content";
import { AiBrytare, AiUppgifter, AnmalanKlar, FlerFunktioner, Markning } from "./Delar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "AI · Next Wave" };

const datum = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
const MODELLER = { text: TEXT_MODEL, bild: IMAGE_MODEL, omskrivning: REWRITE_MODEL, "text och bild": `${TEXT_MODEL}, ${IMAGE_MODEL}`, "text och moderering": [...new Set(Object.values(MODELS))].join(", ") };

/**
 * AI i bolaget (AI-riktlinjerna §3, §7, §9, §11 och §12): omkopplaren för varje funktion, vad den gör och får, vem hos
 * New Wave som godkänt den, märkningen av bilderna och det som anmälts. Användningen läses i Historik. Den gemensamma
 * inloggningen läser; ändringarna görs av en administratör med eget konto.
 */
export default async function Ai() {
  const v = await behorigPersonal("anvandare", "/newwave/craft/ai");
  const [ai, markning, kontakt, anmalda, antal] = await Promise.all([aiLage(v.companyId), markningFor(v.companyId), egenAiKontakt(v.companyId), anmalningar(v.companyId), aiSumma(v.companyId)]);
  const andra = v.roll !== null;
  const rad = (f: AiFunktion) => {
    const u = aiUppgift(f);
    const g = ai.godkanda[f];
    const n = antal[f] ?? 0;
    return (
      <li key={f} className="m-rad min-h-[60px] grid-cols-[minmax(0,1fr)_36px_auto] py-2">
        <span className="min-w-0">
          <span className="block truncate font-semibold">{u.namn}</span>
          <span className="m-dam block truncate text-[12.5px]">{[n ? `Använd ${n.toLocaleString("sv-SE")} ${n === 1 ? "gång" : "gånger"}` : "Inte använd", ...(g ? [`godkänd av ${g.av}`] : [])].join(" · ")}</span>
        </span>
        <AiUppgifter
          funktion={f}
          namn={u.namn}
          rader={[
            { namn: "Gör", varde: u.gor },
            { namn: "Får", varde: u.far },
            { namn: "Modell", varde: `${MODELLER[u.modell]} (${AI_LEVERANTOR})` },
            ...(g ? [{ namn: "Godkänd", varde: `${g.av}, ${datum(g.at)}` }] : []),
            ...(g?.risk && !andra ? [{ namn: "Riskklass", varde: AI_RISK[g.risk] }] : []),
            ...(g?.villkor && !andra ? [{ namn: "Villkor", varde: g.villkor }] : []),
          ]}
          godkand={g ?? null}
          andra={andra}
        />
        <AiBrytare pa={ai.funktioner[f]} last={!andra || ai.iMiljon || !ai.pa} funktion={f} etikett={u.namn} />
      </li>
    );
  };
  const [flodet, demo] = (["flodet", "demo"] as const).map((g) => AI_FUNKTIONSLISTA.filter((f) => aiUppgift(f).grupp === g));

  return (
    <div className="m-sida">
      <Sidhuvud oga="Inställningar" titel="AI">
        <a className="m-knapp-tyst" href="/newwave/craft/historik?visa=ai">
          Användningen
        </a>
      </Sidhuvud>

      <Kort rubrik="Funktioner" slut={ai.pa ? <span className={`m-marke ${AI_FUNKTIONSLISTA.some((f) => ai.funktioner[f]) ? "m-gron" : ""}`}>{AI_FUNKTIONSLISTA.some((f) => ai.funktioner[f]) ? "Påslagen" : "Inget påslaget"}</span> : <span className="m-marke m-rod">Avstängd</span>}>
        <div className="m-rad grid-cols-[minmax(0,1fr)_auto]">
          <span className="min-w-0">
            <span className="block font-semibold">All AI</span>
            {ai.iMiljon || ai.andradAt ? <span className="m-dam block truncate text-[12.5px]">{ai.iMiljon ? "Avstängd i serverns inställningar (AI=av)" : `Ändrad ${datum(ai.andradAt!)} av ${ai.andradAv ?? "okänd"}`}</span> : null}
          </span>
          <AiBrytare pa={ai.pa} last={!andra || ai.iMiljon} />
        </div>
        <ul>{flodet.map(rad)}</ul>
        {nwgMiljo() ? null : (
          <FlerFunktioner antal={demo.length}>
            <ul>{demo.map(rad)}</ul>
          </FlerFunktioner>
        )}
      </Kort>

      {andra ? (
        <Kort rubrik="Märkningen av AI-bilder">
          <Markning text={markning.text} ikon={markning.ikon} placering={markning.placering} kontakt={kontakt ?? ""} standard={process.env.AI_KONTAKT?.trim() ?? ""} />
        </Kort>
      ) : null}

      {anmalda.length ? (
        <Kort rubrik="Anmält om AI" slut={<span className="m-antal">{anmalda.filter((a) => !a.klar).length}</span>}>
          <ul>
            {anmalda.map((a) => (
              <li key={a.id} className={`m-rad grid-cols-[minmax(0,1fr)_auto] py-3 ${a.klar ? "opacity-60" : ""}`}>
                <span className="min-w-0">
                  <span className="block whitespace-pre-wrap break-words">{a.meddelande}</span>
                  <span className="m-dam block break-words">
                    {[a.clubName, ANMALAN_SIDOR[a.sida], datum(a.at)].filter(Boolean).join(" · ")}
                    {a.epost ? (
                      <Fragment>
                        {" · "}
                        <a href={`mailto:${a.epost}`} className="m-lank">
                          {a.epost}
                        </a>
                      </Fragment>
                    ) : null}
                  </span>
                </span>
                {andra ? <AnmalanKlar id={a.id} klar={a.klar} /> : null}
              </li>
            ))}
          </ul>
        </Kort>
      ) : null}
    </div>
  );
}
