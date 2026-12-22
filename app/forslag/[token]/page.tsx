import type { Metadata } from "next";
import { Upplysning } from "@/components/newwave/ai/Upplysning";
import { forslagetsRader, hamtaForslag, lasForslag, markeraVisat } from "@/lib/forslag/forslag";
import { KATEGORI_NAMN } from "@/lib/oversikt/kategori";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Förslag", robots: { index: false, follow: false } };

const kr = (n: number) => `${Math.round(n).toLocaleString("sv-SE")} kr`;

/** Säljarens förslag till kunden (krav 14.3): produkterna med bild och pris, och PDF:en. Ingen inloggning. */
export default async function ForslagSida({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = lasForslag(token);
  const f = id ? await hamtaForslag(id) : null;
  if (f) await markeraVisat(f.id).catch(() => undefined);
  const rader = f ? await forslagetsRader(f) : [];
  const bas = `/api/v1/forslag/${token}`;
  return (
    <div className="min-h-dvh bg-[var(--m-bg)] font-[family-name:var(--m-sans)] text-[var(--m-ink)]">
      <main className="m-sida mx-auto max-w-[1120px] px-[clamp(18px,4vw,56px)] pb-20 pt-10">
        {!f ? (
          <div className="m-kort mx-auto mt-20 grid max-w-[460px] gap-3 p-8">
            <p className="m-oga">Förslag</p>
            <h1 className="m-rubrik2 text-[22px]">Länken har gått ut.</h1>
            <p className="m-dam">Be säljaren om en ny länk.</p>
          </div>
        ) : (
          <>
            <header className="m-huvud">
              <div>
                <p className="m-oga">{f.clubName}</p>
                <h1 className="m-rubrik">{f.rubrik}</h1>
              </div>
              <div className="m-knappar">
                <a href={`${bas}/pdf`} className="m-pill">
                  Ladda ner PDF
                </a>
              </div>
            </header>
            {f.meddelande ? (
              <section className="m-kort grid gap-2 p-6">
                <p className="whitespace-pre-line text-[15px] leading-[1.55]">{f.meddelande}</p>
                <p className="m-dam">{f.saljare}</p>
              </section>
            ) : null}
            <div className="grid gap-[14px] sm:grid-cols-2 lg:grid-cols-3">
              {rader.map((r, i) => (
                <figure key={r.clubProductId} className="m-kort m-upp grid gap-4 p-4" style={{ "--i": i } as React.CSSProperties}>
                  <div className="m-bild aspect-square">
                    {/* eslint-disable-next-line @next/next/no-img-element -- bilderna ritas av sajten själv */}
                    {r.mockupUrl ? <img src={`${bas}/bild/${i}`} alt={r.title} loading="lazy" /> : null}
                  </div>
                  <figcaption className="grid gap-1 px-1">
                    <span className="font-semibold">{r.title}</span>
                    <span className="m-dam">{KATEGORI_NAMN[r.kategori]}</span>
                    <span className="mt-1 flex items-baseline justify-between gap-3">
                      {f.visaPriser ? <span className="font-semibold">{r.pris === null ? (r.egen ? "Pris saknas" : "Pris från New Wave") : `${kr(r.pris)} / st`}</span> : null}
                      <span className="m-dam">minst {r.minQty} st{f.visaPriser ? " · exkl. moms" : ""}</span>
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
            <Upplysning sida="forslag" nyckel={token} bolag={f.companyId} />
          </>
        )}
      </main>
    </div>
  );
}
