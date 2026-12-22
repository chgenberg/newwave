import type { Metadata } from "next";
import { Svarsram, Varusvar } from "@/components/forslag/Svara";
import { Upplysning } from "@/components/newwave/ai/Upplysning";
import { delatTexter } from "@/lib/delat/texter";
import { forslagetsUnderlag, markeraVisat, oppnaForslag } from "@/lib/forslag/forslag";
import { saljTexter } from "@/lib/salj/texter";
import { sprakFor } from "@/lib/sprak";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Förslag", robots: { index: false, follow: false } };

/** Säljarens förslag till kunden (krav 14.3), på kundens språk: produkterna med bild och pris, PDF:en och kundens svar. Ingen inloggning. */
export default async function ForslagSida({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const f = await oppnaForslag(token);
  const u = f ? await forslagetsUnderlag(f, { namn: f.saljare, epost: f.epost }) : null;
  if (f) await markeraVisat(f.id).catch(() => undefined);
  const klubb = u?.klubbar[0];
  const sprak = klubb?.sprak ?? sprakFor(undefined);
  const [t, st] = [delatTexter(sprak), saljTexter(sprak)];
  const de = delatTexter("de");
  const bas = `/api/v1/forslag/${token}`;
  return (
    <div lang={sprak} className="min-h-dvh bg-[var(--m-bg)] font-[family-name:var(--m-sans)] text-[var(--m-ink)]">
      <main className="m-sida mx-auto max-w-[1120px] px-[clamp(18px,4vw,56px)] pb-20 pt-10">
        {!f ? (
          <div className="m-kort mx-auto mt-20 grid max-w-[460px] gap-3 p-8">
            <p className="m-oga">{st.forslag}</p>
            <h1 className="m-rubrik2 text-[22px]">{t.lankSlut}</h1>
            <p className="m-dam">{t.nyLank}</p>
            {/* En länk som inte gäller säger inte vilket språk den hörde till. */}
            <p className="m-dam" lang="de">
              {de.lankSlut} {de.nyLank}
            </p>
          </div>
        ) : (
          <>
            <header className="m-huvud">
              <div className="flex min-w-0 items-center gap-4">
                {klubb?.marke ? (
                  <span className="grid h-16 w-16 shrink-0 place-items-center rounded-[var(--m-r-sm)] bg-[var(--m-surface)] p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element -- märket genom den signerade länken */}
                    <img src={`${bas}/bild/marke?w=240`} alt="" className="max-h-full max-w-full object-contain" />
                  </span>
                ) : null}
                <div className="min-w-0">
                  <p className="m-oga">{f.clubName}</p>
                  <h1 className="m-rubrik [overflow-wrap:anywhere]">{f.rubrik}</h1>
                </div>
              </div>
              {klubb ? (
                <div className="m-knappar">
                  <a href={`${bas}/pdf`} className="m-pill">
                    {t.laddaNerPdf}
                  </a>
                </div>
              ) : null}
            </header>
            {f.meddelande ? (
              <section className="m-kort grid gap-2 p-6">
                <p className="whitespace-pre-line text-[15px] leading-[1.55] [overflow-wrap:anywhere]">{f.meddelande}</p>
                <p className="m-dam">{f.saljare}</p>
              </section>
            ) : null}
            <Svarsram sprak={sprak} token={token}>
              <div className="grid gap-[14px] sm:grid-cols-2 lg:grid-cols-3">
                {(klubb?.varor ?? []).map((v, i) => (
                  <figure key={v.id} className="m-kort m-upp grid content-start gap-4 p-4" style={{ "--i": i } as React.CSSProperties}>
                    <div className="m-bild aspect-square [&>img]:absolute [&>img]:inset-0">
                      {/* eslint-disable-next-line @next/next/no-img-element -- bilderna ritas av sajten själv */}
                      {v.bild ? <img src={`${bas}/bild/${v.id}`} alt={v.titel} loading="lazy" /> : null}
                    </div>
                    <figcaption className="grid gap-1 px-1">
                      <span className="font-semibold">{v.titel}</span>
                      <span className="m-dam">{[v.farg, v.storlekar].filter(Boolean).join(" · ") || st.kategori[v.kategori]}</span>
                      {v.argument.length ? (
                        <ul className="m-dam mt-1 grid gap-0.5">
                          {v.argument.slice(0, 3).map((a) => (
                            <li key={a}>{a}</li>
                          ))}
                        </ul>
                      ) : null}
                      <span className="mt-1 flex items-baseline justify-between gap-3">
                        {f.visaPriser ? <span className="font-semibold">{v.pris ? t.perSt(v.pris) : st.prisSaknas}</span> : null}
                        <span className="m-dam">
                          {t.minst(v.minst)}
                          {f.visaPriser && v.pris ? ` · ${t.exkl}` : ""}
                        </span>
                      </span>
                    </figcaption>
                    <Varusvar id={v.id} titel={v.titel} />
                  </figure>
                ))}
              </div>
            </Svarsram>
            <Upplysning sida="forslag" nyckel={token} bolag={f.companyId} sprak={sprak} />
          </>
        )}
      </main>
    </div>
  );
}
