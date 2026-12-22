import type { Metadata } from "next";
import { Upplysning } from "@/components/newwave/ai/Upplysning";
import { AiMarke } from "@/components/newwave/AiMarke";
import { markningFor } from "@/lib/ai/bolag";
import { AI_ETIKETT, AI_ETIKETT_KOMPOSIT, AI_ETIKETT_TEXT } from "@/lib/ai/etikett";
import { SCHEMA_KALLTYP } from "@/lib/ai/xmp";
import { aiBilderna, type ContentDraft, getDraft } from "@/lib/poc/content";
import { filmLage } from "@/lib/poc/film";
import { godkannandenFor, type GodkannFormat, lasDelning } from "@/lib/poc/material";
import { type DeladFil, deladeFiler } from "@/lib/poc/materialPaket";
import { designensBolag } from "@/lib/poc/store";
import { Kopiera } from "./Kopiera";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Klubbens material", robots: { index: false, follow: false } };

/** AI-uppgiften för maskiner: samma källtyp som står i filerna, på sidan som visar dem (schema.org). */
function aiUppgift(draft: ContentDraft, filer: DeladFil[], texter: boolean, bas: string) {
  const delar = [
    ...filer.flatMap((f) =>
      f.ai ? [{ "@type": f.fil.endsWith(".mp4") ? "VideoObject" : "ImageObject", name: [f.namn, f.matt].filter(Boolean).join(", "), contentUrl: `${bas}/${f.fil}`, digitalSourceType: SCHEMA_KALLTYP[f.ai], description: f.ai === "ai" ? AI_ETIKETT : AI_ETIKETT_KOMPOSIT }] : [],
    ),
    ...(texter && draft.ai ? [{ "@type": "CreativeWork", name: "Texter", digitalSourceType: SCHEMA_KALLTYP.komposit, description: AI_ETIKETT_TEXT }] : []),
  ];
  return delar.length ? JSON.stringify({ "@context": "https://schema.org", "@type": "Collection", name: `Klubbkollektionen, ${draft.clubName}`, hasPart: delar }).replace(/</g, "\\u003c") : null;
}

/** Det delade klubbmaterialet (krav 8.4): de godkända formaten att titta på och ladda ner, utan inloggning. */
export default async function Material({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = lasDelning(token);
  const draft = id ? await getDraft(id, null).catch(() => null) : null;
  const bolag = draft ? await designensBolag(draft.designId).catch(() => null) : null;
  const [godkannanden, aiBilder, film, markning] = await Promise.all([draft ? godkannandenFor([draft]) : null, draft ? aiBilderna([draft]) : null, draft ? filmLage(draft).then((f) => f.finns, () => false) : false, markningFor(bolag)]);
  const godkanda = (draft && godkannanden?.godkant.get(draft.id)) || new Map<GodkannFormat, string>();
  const filer = draft ? deladeFiler(godkanda.keys(), { draft, bilder: aiBilder?.get(draft.id) ?? [], film }) : [];
  const medTexter = godkanda.has("texter") || godkanda.has("nyhetsbrev");
  const bas = `/api/v1/material/${token}`;
  const uppgift = draft ? aiUppgift(draft, filer, medTexter, bas) : null;
  const aiText = draft?.ai ? <AiMarke m={markning} plats="under" text={AI_ETIKETT_TEXT} alltid /> : null;

  return (
    <div className="min-h-dvh bg-[var(--m-bg)] font-[family-name:var(--m-sans)] text-[var(--m-ink)]">
      <main className="m-sida mx-auto max-w-[1120px] px-[clamp(18px,4vw,56px)] pb-20 pt-10">
        {!draft ? (
          <div className="m-kort mx-auto mt-20 grid max-w-[460px] gap-3 p-8">
            <p className="m-oga">Klubbens material</p>
            <h1 className="m-rubrik2 text-[22px]">Länken har gått ut.</h1>
            <p className="m-dam">Be om en ny länk.</p>
          </div>
        ) : (
          <>
            {uppgift ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: uppgift }} /> : null}
            <header className="m-huvud">
              <div>
                <p className="m-oga">{draft.clubName}</p>
                <h1 className="m-rubrik">
                  Klubbkollektionen <em>{draft.designName}.</em>
                </h1>
              </div>
              {filer.length ? (
                <div className="m-knappar">
                  <a href={`${bas}/paket.zip`} className="m-pill">
                    Ladda ner allt
                  </a>
                </div>
              ) : null}
            </header>
            {!filer.length ? <p className="m-tomt m-kort">Materialet är inte klart än.</p> : null}
            <div className="grid gap-[14px] sm:grid-cols-2 lg:grid-cols-3">
              {filer
                .filter((f) => /\.(jpg|mp4)$/.test(f.fil))
                .map((f, i) => (
                  <figure key={f.fil} className="m-kort m-upp grid content-start gap-4 p-4" style={{ "--i": i } as React.CSSProperties}>
                    {f.omslag ? (
                      <video controls preload="none" playsInline poster={`${bas}/${f.omslag}`} src={`${bas}/${f.fil}`} aria-label={[f.namn, draft.clubName, f.ai ? AI_ETIKETT_KOMPOSIT : null].filter(Boolean).join(". ")} className="m-bild aspect-[4/5] w-full bg-[var(--m-tint)] object-contain" />
                    ) : (
                      <a href={`${bas}/${f.fil}`} target="_blank" rel="noopener" className="m-bild aspect-[4/5] bg-[var(--m-tint)]">
                        {/* eslint-disable-next-line @next/next/no-img-element -- bilderna ritas av sajten själv */}
                        <img src={`${bas}/${f.fil}`} alt={[f.namn, draft.clubName, f.ai === "ai" ? AI_ETIKETT : f.ai ? AI_ETIKETT_KOMPOSIT : null].filter(Boolean).join(". ")} loading="lazy" className="absolute inset-0" />
                      </a>
                    )}
                    <figcaption className="grid gap-2 px-1">
                      {/* I bilden är märkningen redan inbränd (lib/ai/etikettBild.ts); här står den när bolaget valt den under. */}
                      {f.ai ? <AiMarke m={markning} plats="under" /> : null}
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block font-semibold">{f.namn}</span>
                          <span className="m-dam">{f.matt}</span>
                        </span>
                        <a href={`${bas}/${f.fil}?ladda`} className="m-knapp-tyst m-liten">
                          Ladda ner
                        </a>
                      </span>
                    </figcaption>
                  </figure>
                ))}
            </div>
            {godkanda.has("nyhetsbrev") ? (
              <section className="m-kort m-lista">
                <div className="m-list-huvud">
                  <span className="grid gap-1.5">
                    <h2 className="m-rubrik2">Nyhetsbrev</h2>
                    {aiText}
                  </span>
                  <a href={`${bas}/nyhetsbrev.html?ladda`} className="m-knapp-tyst m-liten">
                    Ladda ner
                  </a>
                </div>
                <iframe title="Nyhetsbrevet" src={`${bas}/nyhetsbrev.html`} sandbox="" className="h-[640px] w-full border-t border-[var(--m-line)] bg-white" />
              </section>
            ) : null}
            {godkanda.has("texter") ? (
              <section className="m-kort m-lista">
                <div className="m-list-huvud">
                  <span className="grid gap-1.5">
                    <h2 className="m-rubrik2">Texter</h2>
                    {aiText}
                  </span>
                </div>
                {[
                  ["Instagram", draft.texts.instagram],
                  ["Facebook", draft.texts.facebook],
                  ["Nyhetsbrev", `${draft.texts.newsletter.subject}\n\n${draft.texts.newsletter.body}`],
                ].map(([namn, text]) => (
                  <div key={namn} className="m-rad grid-cols-[minmax(0,1fr)_auto] items-start py-5">
                    <div className="min-w-0">
                      <p className="m-oga-utan">{namn}</p>
                      <p className="mt-2 whitespace-pre-line text-[14.5px] leading-[1.55]">{text}</p>
                    </div>
                    <Kopiera text={text} />
                  </div>
                ))}
              </section>
            ) : null}
            <Upplysning sida="material" nyckel={token} bolag={bolag} />
          </>
        )}
      </main>
    </div>
  );
}
