import Link from "next/link";
import { aktivtBolag } from "@/lib/konto/bolag";
import { Info } from "@/components/poc/craft/Info";
import { Empty, Pill, Section, Stats, type Tone, when } from "@/components/poc/craft/integration/parts";
import { nwgBaser, nwgEjKlara } from "@/lib/nwg/bas";
import { nwgLage } from "@/lib/nwg/config";
import { granskarenPa } from "@/lib/nwg/granska";
import { sortiment } from "@/lib/nwg/sortiment";
import { type NwgStil, stilar, stilLage, type StilLage } from "@/lib/nwg/stil";
import { listClubProducts } from "@/lib/poc/store";
import { MerchKnapp } from "./MerchKnapp";
import { NwgAtgarder } from "./NwgAtgarder";
import { nwgStatus, type NwgSummor } from "./summor";

const LAGE: Record<StilLage, { tone: Tone; text: string }> = {
  förberedd: { tone: "grå", text: "Förberedd" },
  kontrollerad: { tone: "grön", text: "Kontrollerad hos New Wave" },
  uppladdad: { tone: "blå", text: "Hos New Wave" },
  ändrad: { tone: "gul", text: "Ändrad sedan uppladdningen" },
  avstängd: { tone: "grå", text: "Avstängd hos New Wave" },
  nekad: { tone: "röd", text: "Nekad av New Wave" },
  anmärkning: { tone: "gul", text: "Anmärkning" },
  fel: { tone: "röd", text: "Gick inte att bygga" },
};
const cm = (v: number) => v.toLocaleString("sv-SE");
const DESIGN_ID = /^[A-Za-z0-9_-]{1,80}$/;
const NOLL: NwgSummor = { forberedda: 0, kontrollerade: 0, nekade: 0, uppladdade: 0, andrade: 0, avstangda: 0, ejPaslagna: 0, avstangdaAndrade: 0, anmarkningar: 0, fel: 0, vantar: 0, begarda: 0 };
/** En enda stils läge som summor, så att knapparna för en rad följer samma regler som för en kollektion. */
const radSummor = (x: NwgStil): NwgSummor => ({
  ...NOLL,
  forberedda: x.lage === "förberedd" || x.lage === "kontrollerad" || x.lage === "nekad" ? 1 : 0,
  kontrollerade: x.lage === "kontrollerad" ? 1 : 0,
  nekade: x.lage === "nekad" ? 1 : 0,
  uppladdade: x.lage === "uppladdad" ? 1 : 0,
  andrade: x.lage === "ändrad" ? 1 : 0,
  avstangda: x.lage === "avstängd" ? 1 : 0,
  ejPaslagna: x.lage === "avstängd" && x.avSkal === "ny" ? 1 : 0,
  begarda: x.begard ? 1 : 0,
});

/**
 * New Waves Merch API på Crafts integrationssida: om vi når API:et, sortimentet vi hämtat, och produkterna som är
 * förberedda för New Wave – med filerna som skickas, läget hos New Wave och knapparna dit. Med `design` (en eller
 * flera designer, kommaskilda) visas en kollektions produkter. Vad som går att skicka avgör NWG_SEND.
 */
export async function MerchPanel({ design }: { design?: string }) {
  const bolag = await aktivtBolag();
  const lage = nwgLage();
  const tillatet = { kontrollerar: lage.kontrollerar, skickar: lage.skickar };
  const s = sortiment();
  const baser = nwgBaser();
  const ejKlara = nwgEjKlara();
  const designIds = (design ?? "").split(",").filter((x) => DESIGN_ID.test(x)).slice(0, 50);
  const urval = designIds.length ? designIds : undefined;
  const [tal, valda, senaste] = await Promise.all([stilLage(bolag).catch(() => null), urval ? stilLage(bolag, urval).catch(() => null) : null, stilar({ designIds: urval, limit: urval ? 300 : 12, bolag }).catch(() => [])]);
  const titlar = new Map((senaste.length ? await listClubProducts({ ids: senaste.map((x) => x.clubProductId), bolag }).catch(() => []) : []).map((p) => [p.id, p]));
  const skuer = s?.plagg.reduce((n, p) => n + Object.keys(p.skuer).length, 0) ?? 0;
  const attSe = (tal?.anmarkningar ?? 0) + (tal?.fel ?? 0) + (tal?.nekade ?? 0) + (tal?.andrade ?? 0);

  return (
    <>
      <div className="mt-6 min-w-0 rounded-[22px] border border-[var(--nw-line)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[15px] font-semibold text-[var(--nw-ink)]">New Waves Merch API</p>
          <Info label="Om Merch API:et">
            Blankplaggen hämtas från New Wave. Produkterna förbereds här – tryckfil, placeringsbild och produktbild – och kontrolleras.{" "}
            {lage.skickar
              ? "New Wave kontrollerar varje produkt innan den laddas upp. En ny produkt laddas upp avstängd: den sparas hos New Wave med sina filer, men syns inte hos Intersport förrän den slås på. Avstämningen jämför det vi laddat upp med New Waves katalog."
              : lage.kontrollerar
                ? "New Waves kontroll går att köra, och sparar ingenting hos dem. Uppladdningen är inte påslagen."
                : "Inget skickas till New Wave förrän uppladdningen slås på."}
          </Info>
          <Pill tone={lage.redo ? "grön" : "röd"}>{lage.redo ? "Klar" : "Inställningar saknas"}</Pill>
          <Pill tone={lage.skickar ? "blå" : "grå"}>{lage.skickar ? "Uppladdning på" : lage.kontrollerar ? "Bara kontroll hos New Wave" : "Bara hämtning"}</Pill>
          <Pill tone={granskarenPa() ? "grön" : "grå"}>{granskarenPa() ? "Bildgranskning på" : "Bildgranskning av"}</Pill>
        </div>
        {lage.problem.length ? (
          <ul className="mt-3 flex flex-col gap-1.5">
            {lage.problem.map((p) => (
              <li key={p} className="rounded-xl bg-[#FDECEC] px-3 py-2 text-[13px] text-[#9B1C1C]">
                {p}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-4 flex flex-wrap items-start gap-3">
          <MerchKnapp vad="synka" disabled={!lage.redo} ghost={Boolean(s)} />
          <MerchKnapp vad="forbered" disabled={!baser.length || !tal?.vantar} />
          {(tal?.uppladdade ?? 0) + (tal?.andrade ?? 0) + (tal?.avstangda ?? 0) > 0 ? <MerchKnapp vad="stamAv" disabled={!lage.redo} ghost /> : null}
        </div>
      </div>

      <Stats
        items={[
          { label: "Plagg i sortimentet", value: baser.length, hint: s ? `${skuer.toLocaleString("sv-SE")} varianter · hämtat ${when(s.synkadAt)}` : "inte hämtat än", tone: s ? undefined : "gul" },
          { label: "Förberedda för New Wave", value: tal?.forberedda ?? 0, hint: tal?.vantar ? `${tal.vantar.toLocaleString("sv-SE")} väntar på att förberedas` : tal?.kontrollerade ? `${tal.kontrollerade.toLocaleString("sv-SE")} kontrollerade hos New Wave` : "inte kontrollerade hos New Wave" },
          { label: "Hos New Wave", value: (tal?.uppladdade ?? 0) + (tal?.andrade ?? 0) + (tal?.avstangda ?? 0), hint: tal?.uppladdade || tal?.andrade || tal?.avstangda ? `${((tal?.uppladdade ?? 0) + (tal?.andrade ?? 0)).toLocaleString("sv-SE")} påslagna · ${(tal?.avstangda ?? 0).toLocaleString("sv-SE")} avstängda` : "inget uppladdat" },
          { label: "Att se över", value: attSe, tone: attSe ? "gul" : undefined, hint: [tal?.nekade ? `${tal.nekade} nekade av New Wave` : "", tal?.andrade ? `${tal.andrade} ändrade` : "", tal?.fel ? `${tal.fel} gick inte att bygga` : ""].filter(Boolean).join(" · ") || "anmärkningar och fel" },
        ]}
      />

      {ejKlara.length ? (
        <p className="mt-3 rounded-2xl bg-[#FFF4D6] p-4 text-[13.5px] text-[#7A5A00]">
          {ejKlara.length === 1 ? "Ett plagg" : `${ejKlara.length} plagg`} i New Waves sortiment går inte att trycka på än: {ejKlara.map((p) => `${p.namn} (${p.nr}) ${p.skal}`).join("; ")}.
        </p>
      ) : null}

      <Section
        title={urval ? "Kollektionens produkter" : "Senast förberedda"}
        aside={
          urval ? (
            <div className="flex flex-col items-start gap-2 sm:items-end">
              {valda ? <NwgAtgarder designIds={urval} summor={valda} tillatet={tillatet} uppdatera /> : null}
              <Link href="/newwave/craft/integration" className="text-[12.5px] text-[var(--nw-muted)] underline underline-offset-4 hover:text-[var(--nw-ink)]">
                Visa de senast förberedda
              </Link>
            </div>
          ) : undefined
        }
      >
        {urval && valda && nwgStatus(valda) ? <p className="mt-2 text-[13px] text-[var(--nw-muted)]">{nwgStatus(valda)}</p> : null}
        {senaste.length ? (
          <ul className="mt-3 divide-y divide-[var(--nw-line)] rounded-[22px] border border-[var(--nw-line)]">
            {senaste.map((x) => {
              const p = titlar.get(x.clubProductId);
              const st = x.lage === "avstängd" && x.avSkal === "ny" ? { tone: "blå" as Tone, text: "Uppladdad, inte påslagen" } : LAGE[x.lage];
              const fil = (namn: string) => `/api/v1/craft/nwg/stil/${encodeURIComponent(x.clubProductId)}/fil/${namn}`;
              return (
                <li key={x.clubProductId} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p?.mockupUrl ? <img src={p.mockupUrl.replace("s=800", "s=480")} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-xl bg-[var(--nw-soft)] object-contain" /> : null}
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold text-[var(--nw-ink)]">{p?.title ?? x.referens}</p>
                      <p className="truncate text-[12.5px] text-[var(--nw-muted)]">
                        {x.matt ? `${x.matt.yta} · ${cm(x.matt.breddCm)} × ${cm(x.matt.hojdCm)} cm · ${x.matt.farg} · ${x.matt.vektor ? "vektor" : "bild"}${x.matt.marke ? ` · ${x.matt.marke}` : ""} · ${x.matt.granskad}` : x.produktnummer}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[11.5px] text-[var(--nw-faint)]">
                        PUT /styles/{x.referens}/{x.produktnummer}
                        {x.styleId ? ` · styleId ${x.styleId}` : ""}
                      </p>
                      {x.problem.map((t) => (
                        <p key={t} className="mt-1 text-[12.5px] text-[#9B1C1C]">
                          {t}
                        </p>
                      ))}
                      {x.nwFel ? <p className="mt-1 text-[12.5px] text-[#9B1C1C]">New Wave: {x.nwFel}</p> : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col gap-2 sm:items-end">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] sm:justify-end">
                      <Pill tone={st.tone}>{st.text}</Pill>
                      {x.lage !== "fel" ? (
                        <>
                          <a href={fil("tryck")} target="_blank" rel="noreferrer" className="text-[var(--nw-muted)] underline underline-offset-4 hover:text-[var(--nw-ink)]">
                            Tryckfil
                          </a>
                          <a href={fil("placering")} target="_blank" rel="noreferrer" className="text-[var(--nw-muted)] underline underline-offset-4 hover:text-[var(--nw-ink)]">
                            Placering
                          </a>
                          <a href={`/api/v1/craft/nwg/stil/${encodeURIComponent(x.clubProductId)}/paket`} className="text-[var(--nw-muted)] underline underline-offset-4 hover:text-[var(--nw-ink)]">
                            Hela paketet
                          </a>
                        </>
                      ) : null}
                    </div>
                    <NwgAtgarder ids={[x.clubProductId]} summor={radSummor(x)} tillatet={tillatet} liten uppdatera />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>{baser.length ? "Inget är förberett än. Publicera en design på New Waves plagg under Klubbkollektion, och tryck sedan Förbered väntande." : "Hämta sortimentet först."}</Empty>
        )}
      </Section>
    </>
  );
}
