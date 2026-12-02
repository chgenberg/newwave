import { Info } from "@/components/poc/craft/Info";
import { Empty, Pill, Section, Stats, type Tone, when } from "@/components/poc/craft/integration/parts";
import { nwgBaser, nwgEjKlara } from "@/lib/nwg/bas";
import { nwgLage } from "@/lib/nwg/config";
import { granskarenPa } from "@/lib/nwg/granska";
import { sortiment } from "@/lib/nwg/sortiment";
import { stilar, stilLage, type StilStatus } from "@/lib/nwg/stil";
import { listClubProducts } from "@/lib/poc/store";
import { MerchKnapp } from "./MerchKnapp";

const STATUS: Record<StilStatus, { tone: Tone; text: string }> = { förberedd: { tone: "grön", text: "Förberedd" }, anmärkning: { tone: "gul", text: "Anmärkning" }, fel: { tone: "röd", text: "Gick inte att bygga" }, uppladdad: { tone: "blå", text: "Uppladdad" } };
const cm = (v: number) => v.toLocaleString("sv-SE");

/**
 * New Waves Merch API på Crafts integrationssida: om vi når API:et, sortimentet vi hämtat, och produkterna som är
 * förberedda för New Wave – med filerna som skulle skickas. Uppladdningen är avstängd tills NWG_SEND är satt.
 */
export async function MerchPanel() {
  const lage = nwgLage();
  const s = sortiment();
  const baser = nwgBaser();
  const ejKlara = nwgEjKlara();
  const [tal, senaste] = await Promise.all([stilLage().catch(() => null), stilar({ limit: 12 }).catch(() => [])]);
  const titlar = new Map((senaste.length ? await listClubProducts({ ids: senaste.map((x) => x.clubProductId) }).catch(() => []) : []).map((p) => [p.id, p]));
  const skuer = s?.plagg.reduce((n, p) => n + Object.keys(p.skuer).length, 0) ?? 0;

  return (
    <>
      <div className="mt-6 min-w-0 rounded-[22px] border border-[var(--nw-line)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[15px] font-semibold text-[var(--nw-ink)]">New Waves Merch API</p>
          <Info label="Om Merch API:et">
            Blankplaggen hämtas från New Wave. Produkterna förbereds här – tryckfil, placeringsbild och produktbilder – och kontrolleras.{" "}
            {lage.skickar ? "Förberedda produkter kan laddas upp." : "Inget skickas till New Wave förrän uppladdningen slås på."}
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
        </div>
      </div>

      <Stats
        items={[
          { label: "Plagg i sortimentet", value: baser.length, hint: s ? `${skuer.toLocaleString("sv-SE")} varianter · hämtat ${when(s.synkadAt)}` : "inte hämtat än", tone: s ? undefined : "gul" },
          { label: "Förberedda för New Wave", value: tal?.forberedda ?? 0, hint: tal?.uppladdade ? `${tal.uppladdade} uppladdade` : "inget uppladdat" },
          { label: "Med anmärkning", value: (tal?.anmarkningar ?? 0) + (tal?.fel ?? 0), tone: (tal?.anmarkningar ?? 0) + (tal?.fel ?? 0) ? "gul" : undefined, hint: tal?.fel ? `${tal.fel} gick inte att bygga` : "kontrollen före uppladdning" },
          { label: "Väntar på att förberedas", value: tal?.vantar ?? 0, hint: "publicerade klubbprodukter" },
        ]}
      />

      {ejKlara.length ? (
        <p className="mt-3 rounded-2xl bg-[#FFF4D6] p-4 text-[13.5px] text-[#7A5A00]">
          {ejKlara.length === 1 ? "Ett plagg" : `${ejKlara.length} plagg`} i New Waves sortiment går inte att trycka på än: {ejKlara.map((p) => `${p.namn} (${p.nr}) ${p.skal}`).join("; ")}.
        </p>
      ) : null}

      <Section title="Förberedda produkter">
        {senaste.length ? (
          <ul className="mt-3 divide-y divide-[var(--nw-line)] rounded-[22px] border border-[var(--nw-line)]">
            {senaste.map((x) => {
              const p = titlar.get(x.clubProductId);
              const st = STATUS[x.status];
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
                      </p>
                      {x.problem.map((t) => (
                        <p key={t} className="mt-1 text-[12.5px] text-[#9B1C1C]">
                          {t}
                        </p>
                      ))}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] sm:justify-end">
                    <Pill tone={st.tone}>{st.text}</Pill>
                    {x.status !== "fel" ? (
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
