import Link from "next/link";
import { aktivtBolag } from "@/lib/konto/bolag";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import { type Tone, when } from "@/components/poc/craft/integration/parts";
import { nwgBaser, nwgEjKlara } from "@/lib/nwg/bas";
import { nwgLage } from "@/lib/nwg/config";
import { granskarenPa } from "@/lib/nwg/granska";
import { pausTill } from "@/lib/nwg/paus";
import { sortiment } from "@/lib/nwg/sortiment";
import { type NwgStil, stilar, stilLage, type StilLage } from "@/lib/nwg/stil";
import { listClubProducts } from "@/lib/poc/store";
import { Tillval } from "@/components/koppling/Tillval";
import { kan } from "@/lib/konto/roller";
import { inloggad } from "@/lib/konto/session";
import { tillval } from "@/lib/koppling/tillval";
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
/** Lägets ton som mallens märke (`m-marke`). */
const MARKE: Record<Tone, string> = { grå: "m-gra", blå: "m-bla", gul: "m-gul", grön: "m-gron", röd: "m-rod" };
const Marke = ({ tone, children }: { tone: Tone; children: React.ReactNode }) => <span className={`m-marke ${MARKE[tone]}`}>{children}</span>;
const fmt = (n: number) => n.toLocaleString("sv-SE");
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
  const [inne, val, vantar] = await Promise.all([inloggad(), tillval(bolag).catch(() => ({ extrafalt: false })), pausTill("api")]);
  const admin = !inne || kan(inne.role, "anvandare");
  const s = sortiment();
  const baser = nwgBaser();
  const ejKlara = nwgEjKlara();
  const designIds = (design ?? "").split(",").filter((x) => DESIGN_ID.test(x)).slice(0, 50);
  const urval = designIds.length ? designIds : undefined;
  const [tal, valda, senaste] = await Promise.all([stilLage(bolag).catch(() => null), urval ? stilLage(bolag, urval).catch(() => null) : null, stilar({ designIds: urval, limit: urval ? 300 : 12, bolag }).catch(() => [])]);
  const titlar = new Map((senaste.length ? await listClubProducts({ ids: senaste.map((x) => x.clubProductId), bolag }).catch(() => []) : []).map((p) => [p.id, p]));
  const skuer = s?.plagg.reduce((n, p) => n + Object.keys(p.skuer).length, 0) ?? 0;
  const attSe = (tal?.anmarkningar ?? 0) + (tal?.fel ?? 0) + (tal?.nekade ?? 0) + (tal?.andrade ?? 0);

  const siffror: { label: string; value: number; tone?: Tone; hint: string }[] = [
    { label: "Plagg i sortimentet", value: baser.length, hint: s ? `${fmt(skuer)} varianter · hämtat ${when(s.synkadAt)}` : "inte hämtat än", tone: s ? undefined : "gul" },
    { label: "Förberedda", value: tal?.forberedda ?? 0, hint: tal?.vantar ? `${tal.vantar.toLocaleString("sv-SE")} väntar på att förberedas` : tal?.kontrollerade ? `${tal.kontrollerade.toLocaleString("sv-SE")} kontrollerade hos New Wave` : "inte kontrollerade hos New Wave" },
    { label: "Hos New Wave", value: (tal?.uppladdade ?? 0) + (tal?.andrade ?? 0) + (tal?.avstangda ?? 0), hint: tal?.uppladdade || tal?.andrade || tal?.avstangda ? `${((tal?.uppladdade ?? 0) + (tal?.andrade ?? 0)).toLocaleString("sv-SE")} påslagna · ${(tal?.avstangda ?? 0).toLocaleString("sv-SE")} avstängda` : "inget uppladdat" },
    { label: "Att se över", value: attSe, tone: attSe ? "gul" : undefined, hint: [tal?.nekade ? `${tal.nekade} nekade av New Wave` : "", tal?.andrade ? `${tal.andrade} ändrade` : "", tal?.fel ? `${tal.fel} gick inte att bygga` : ""].filter(Boolean).join(" · ") || "anmärkningar och fel" },
  ];

  return (
    <div className="grid min-w-0 gap-[14px]">
      <Kort rubrik="New Waves Merch API">
        <div className="flex flex-wrap gap-1.5 px-6 pb-4">
          <Marke tone={lage.redo ? "grön" : "röd"}>{lage.redo ? "Klar" : "Inställningar saknas"}</Marke>
          <Marke tone={lage.skickar ? "blå" : "grå"}>{lage.skickar ? "Uppladdning på" : lage.kontrollerar ? "Bara kontroll hos New Wave" : "Bara hämtning"}</Marke>
          <Marke tone={granskarenPa() ? "grön" : "grå"}>{granskarenPa() ? "Bildgranskning på" : "Bildgranskning av"}</Marke>
          {vantar ? <Marke tone="gul">New Wave har bett oss vänta till {vantar}</Marke> : null}
        </div>
        {lage.problem.length ? (
          <ul className="grid gap-1.5 px-6 pb-4">
            {lage.problem.map((p) => (
              <li key={p} className="rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--m-danger)]">
                {p}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-start gap-3 border-t border-[var(--m-line)] px-6 py-5">
          <MerchKnapp vad="synka" disabled={!lage.redo} ghost={Boolean(s)} />
          <MerchKnapp vad="forbered" disabled={!baser.length || !tal?.vantar} />
          {(tal?.uppladdade ?? 0) + (tal?.andrade ?? 0) + (tal?.avstangda ?? 0) > 0 ? <MerchKnapp vad="stamAv" disabled={!lage.redo} ghost /> : null}
          <Link href="/newwave/craft/kanaler" className="m-knapp-tyst">
            Kanaler
          </Link>
        </div>
        {admin ? (
          <div className="m-rad min-h-[56px] grid-cols-[minmax(0,1fr)_auto]">
            <span>Skicka designens version och tryckets färger (hex och PMS)</span>
            <Tillval pa={val.extrafalt} />
          </div>
        ) : null}
      </Kort>

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
        {siffror.map((x) => (
          <div key={x.label} className="m-kort min-w-0 px-5 py-4">
            <p className="m-oga-utan truncate">{x.label}</p>
            <p className={`m-tal mt-2.5 tabular-nums ${x.tone === "röd" ? "text-[var(--m-danger)]" : x.tone === "gul" ? "text-[var(--m-gul)]" : ""}`}>{fmt(x.value)}</p>
            <p className="m-dam mt-1.5 truncate text-[12.5px]">{x.hint}</p>
          </div>
        ))}
      </div>

      {ejKlara.length ? (
        <p className="rounded-[var(--m-r-sm)] bg-[var(--m-gul-bg)] px-5 py-3.5 text-[13.5px] font-semibold text-[var(--m-gul)]">
          {ejKlara.length === 1 ? "Ett plagg" : `${ejKlara.length} plagg`} i New Waves sortiment går inte att trycka på än: {ejKlara.map((p) => `${p.namn} (${p.nr}) ${p.skal}`).join("; ")}.
        </p>
      ) : null}

      <Kort rubrik={urval ? "Kollektionens produkter" : "Senast förberedda"} slut={urval && valda ? <NwgAtgarder designIds={urval} summor={valda} tillatet={tillatet} uppdatera /> : undefined}>
        {urval && valda && nwgStatus(valda) ? <p className="m-dam px-6 pb-4">{nwgStatus(valda)}</p> : null}
        {senaste.length ? (
          <ul>
            {senaste.map((x) => {
              const p = titlar.get(x.clubProductId);
              const st = x.lage === "avstängd" && x.avSkal === "ny" ? { tone: "blå" as Tone, text: "Uppladdad, inte påslagen" } : LAGE[x.lage];
              const fil = (namn: string) => `/api/v1/craft/nwg/stil/${encodeURIComponent(x.clubProductId)}/fil/${namn}`;
              return (
                <li key={x.clubProductId} className="m-rad grid-cols-[64px_minmax(0,1fr)] items-start gap-y-3 py-3.5 sm:grid-cols-[64px_minmax(0,1fr)_auto]">
                  <span className="m-bild h-16 w-16 outline outline-1 -outline-offset-1 outline-[var(--m-line)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p?.mockupUrl ? <img src={p.mockupUrl.replace("s=800", "s=480")} alt="" loading="lazy" className="absolute inset-0" /> : null}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{p?.title ?? x.referens}</p>
                    <p className="m-dam truncate text-[12.5px]">
                      {x.matt ? `${x.matt.yta} · ${cm(x.matt.breddCm)} × ${cm(x.matt.hojdCm)} cm · ${x.matt.farg} · ${x.matt.vektor ? "vektor" : "bild"}${x.matt.marke ? ` · ${x.matt.marke}` : ""} · ${x.matt.granskad}` : x.produktnummer}
                    </p>
                    {x.matt?.farger?.length ? (
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]" data-tryckfarger>
                        {x.matt.farger.map((f) => (
                          <span key={f.hex} className="inline-flex items-center gap-1.5">
                            <i className="h-3 w-3 rounded-full outline outline-1 outline-[var(--m-line-2)]" style={{ background: f.hex }} aria-hidden />
                            {f.hex} · {f.pms}
                          </span>
                        ))}
                        {x.matt.version ? <span className="m-dam">version {x.matt.version}</span> : null}
                      </p>
                    ) : null}
                    <p className="mt-0.5 truncate font-[family-name:var(--m-mono)] text-[11.5px] text-[var(--m-muted)]">
                      PUT /styles/{x.referens}/{x.produktnummer}
                      {x.styleId ? ` · styleId ${x.styleId}` : ""}
                    </p>
                    {x.problem.map((t) => (
                      <p key={t} className="m-fel mt-1 text-[12.5px]">
                        {t}
                      </p>
                    ))}
                    {x.nwFel ? <p className="m-fel mt-1 text-[12.5px]">New Wave: {x.nwFel}</p> : null}
                    {x.hosNw?.skiljer ? (
                      <p className="m-fel mt-1 text-[12.5px]">
                        {x.hosNw.aktiv ? "Påslagen hos New Wave, avstängd här" : "Syns inte hos New Wave, påslagen här"} ({when(x.hosNw.at)})
                      </p>
                    ) : null}
                  </div>
                  <div className="col-span-2 flex flex-col gap-2 sm:col-span-1 sm:items-end">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] sm:justify-end">
                      <Marke tone={st.tone}>{st.text}</Marke>
                      {x.lage !== "fel" ? (
                        <>
                          <a href={fil("tryck")} target="_blank" rel="noreferrer" className="m-lank text-[13px] underline underline-offset-4">
                            Tryckfil
                          </a>
                          <a href={fil("placering")} target="_blank" rel="noreferrer" className="m-lank text-[13px] underline underline-offset-4">
                            Placering
                          </a>
                          <a href={`/api/v1/craft/nwg/stil/${encodeURIComponent(x.clubProductId)}/paket`} className="m-lank text-[13px] underline underline-offset-4">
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
          <p className="m-tomt">{baser.length ? "Inget är förberett än." : "Hämta sortimentet först."}</p>
        )}
        {urval ? (
          <div className="border-t border-[var(--m-line)] px-6 py-4">
            <Link href="/newwave/craft/integration" className="m-lank underline underline-offset-4">
              Visa de senast förberedda
            </Link>
          </div>
        ) : null}
      </Kort>
    </div>
  );
}
