import type { Metadata } from "next";
import { AiMarke } from "@/components/newwave/AiMarke";
import { AI_ETIKETT_KOMPOSIT } from "@/lib/ai/etikett";
import { aiLage, MARKNING_STANDARD } from "@/lib/ai/lage";
import { getDraft, MED_AI_FOTO, type MediaKind, scenePhotos } from "@/lib/poc/content";
import { godkantMaterial, lasDelning } from "@/lib/poc/material";
import { deladeFiler } from "@/lib/poc/materialPaket";
import { Kopiera } from "./Kopiera";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Klubbens material", robots: { index: false, follow: false } };

/** Det delade klubbmaterialet (krav 8.4): de godkända formaten att titta på och ladda ner, utan inloggning. */
export default async function Material({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = lasDelning(token);
  const draft = id ? await getDraft(id, null).catch(() => null) : null;
  const godkanda = draft ? ((await godkantMaterial([draft.id])).get(draft.id) ?? new Map()) : new Map();
  const filer = deladeFiler(godkanda.keys());
  // AI-märkningen: formaten med klubbens miljöbild (ett AI-foto).
  const medAi = draft ? (await scenePhotos(draft.products.map((p) => p.id)).catch(() => new Map())).size > 0 : false;
  const markning = (await aiLage().catch(() => null))?.markning ?? MARKNING_STANDARD;
  const bas = `/api/v1/material/${token}`;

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
                .filter((f) => f.fil.endsWith(".jpg"))
                .map((f, i) => (
                  <figure key={f.fil} className="m-kort m-upp grid gap-4 p-4" style={{ "--i": i } as React.CSSProperties}>
                    <a href={`${bas}/${f.fil}`} target="_blank" rel="noopener" className="m-bild aspect-[4/5] bg-[var(--m-tint)]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- bilderna ritas av sajten själv */}
                      <img src={`${bas}/${f.fil}`} alt={f.namn} loading="lazy" />
                      {medAi && MED_AI_FOTO.includes(f.format as MediaKind) ? <AiMarke m={markning} text={AI_ETIKETT_KOMPOSIT} /> : null}
                    </a>
                    <figcaption className="flex items-center justify-between gap-3 px-1">
                      <span>
                        <span className="block font-semibold">{f.namn}</span>
                        <span className="m-dam">{f.matt}</span>
                      </span>
                      <a href={`${bas}/${f.fil}?ladda`} className="m-knapp-tyst m-liten">
                        Ladda ner
                      </a>
                    </figcaption>
                  </figure>
                ))}
            </div>
            {godkanda.has("nyhetsbrev") ? (
              <section className="m-kort m-lista">
                <div className="m-list-huvud">
                  <h2 className="m-rubrik2">Nyhetsbrev</h2>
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
                  <h2 className="m-rubrik2">Texter</h2>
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
          </>
        )}
      </main>
    </div>
  );
}
