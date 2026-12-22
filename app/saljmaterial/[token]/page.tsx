import type { Metadata } from "next";
import { Upplysning } from "@/components/newwave/ai/Upplysning";
import { Bildspel } from "@/components/salj/Bildspel";
import { Sidan } from "@/components/salj/Sidan";
import { Smal } from "@/components/salj/Smal";
import { sidhtml } from "@/components/salj/Ytan";
import { oppna, raknaVisning } from "@/lib/salj/delning";
import { innehallet } from "@/lib/salj/dokument";
import { saljTexter } from "@/lib/salj/texter";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Next Wave", robots: { index: false, follow: false } };

/**
 * Säljbladet, katalogen eller presentationen genom en delad länk (krav 8.1 och 14.3), utan konto: sidorna som de blir på
 * en dator, och samma innehåll i läsbar storlek på en telefon. Inget om andra klubbar eller interna priser.
 */
export default async function DelatSaljmaterial({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const o = await oppna(token);
  if (!o) {
    // Länken säger inte vilket språk den hörde till: beskedet står på båda.
    const [sv, de] = [saljTexter("sv"), saljTexter("de")];
    return (
      <div className="min-h-dvh bg-[var(--m-bg)] font-[family-name:var(--m-sans)] text-[var(--m-ink)]">
        <main className="m-kort mx-auto grid w-[min(460px,calc(100%-32px))] translate-y-20 gap-3 p-8">
          <h1 className="m-rubrik2 text-[22px]">{sv.lankSlut}</h1>
          <p className="m-dam">{sv.nyLank}</p>
          <p className="m-dam" lang="de">
            {de.lankSlut} {de.nyLank}
          </p>
        </main>
      </div>
    );
  }
  const d = o.dokument;
  const i = await innehallet(d);
  if (o.lank) await raknaVisning(o.lank).catch(() => undefined);
  const { sprak } = i.underlag;
  const t = saljTexter(sprak);
  const land = i.underlag.klubbar[0]?.land;
  const lank = { token, dokument: d.id, utgar: o.utgar, land };
  const ytor = sidhtml(i.ytor, lank);
  const ppt = d.slag === "presentation";
  const filer = [["pdf", t.hamtaPdf], ...(ppt ? [["pptx", t.hamtaPpt]] : []), ["zip", t.hamtaBilder]];
  return (
    <div lang={sprak} className="min-h-dvh bg-[var(--m-bg)] font-[family-name:var(--m-sans)] text-[var(--m-ink)]">
      <main className="m-sida mx-auto max-w-[1180px] px-[clamp(14px,3vw,40px)] pb-20 pt-8">
        <header className="m-huvud">
          <h1 className="m-rubrik text-[24px]">{d.titel}</h1>
          <div className="m-knappar max-sm:grid max-sm:w-full max-sm:grid-cols-3 max-sm:[&>.m-knapp]:order-first max-sm:[&>.m-knapp]:col-span-3">
            {filer.map(([fil, namn]) => (
              <a key={fil} href={`/api/v1/salj/${token}/${fil}`} className="m-knapp-tyst" download>
                {namn}
              </a>
            ))}
            {ppt ? <Bildspel sidor={ytor.map((y) => y.html)} sprak={sprak} /> : null}
          </div>
        </header>
        <div className="md:hidden">
          <Smal sidor={i.sidor.filter((s) => s.med)} lank={lank} />
        </div>
        <div className="hidden gap-5 md:grid">
          {ytor.map((y, n) => (
            <Sidan key={n} html={y.html} className={`w-full rounded-[var(--m-r-sm)] shadow-[0_0_0_1px_var(--m-line)] ${y.format === "a4" ? "mx-auto max-w-[860px]" : ""}`} />
          ))}
        </div>
        <Upplysning sida="salj" nyckel={token} bolag={d.companyId} sprak={sprak} />
      </main>
    </div>
  );
}
