import { markningFor } from "@/lib/ai/bolag";
import { aktivtBolag } from "@/lib/konto/bolag";
import type { Metadata } from "next";
import Link from "next/link";
import { Crest, fmtN } from "@/components/newwave/craft/parts";
import { Pil } from "@/components/newwave/craft/mall";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { DraftActions, CreateDrafts } from "@/components/poc/craft/content/DraftActions";
import { Gammalt } from "@/components/poc/craft/content/Gammalt";
import { MaterialGodkann } from "@/components/poc/craft/content/MaterialGodkann";
import { AndraMejl, AndraTexter } from "@/components/poc/craft/content/Texter";
import { hasOpenAIKey } from "@/lib/openai";
import { gammalt } from "@/lib/poc/gammalt";
import { aiVantar, godkannandenFor } from "@/lib/poc/material";
import { materialRutor } from "@/lib/poc/materialVy";
import { SceneBulk, SceneCard } from "@/components/poc/craft/content/SceneButtons";
import { SendMail } from "@/components/poc/craft/content/SendMail";
import { LankVal } from "@/components/poc/craft/OrderControls";
import { fmtWhen } from "@/components/poc/craft/orderParts";
import { requireRole } from "@/lib/poc/auth";
import { pocClub } from "@/lib/poc/build";
import {
  type ContentDraft,
  draftDesigns,
  draftUrls,
  listDrafts,
  mailText,
  garmentPhotos,
  scenePhotos,
  scenesLeft,
} from "@/lib/poc/content";
import { mejlLage, mejlUtskick, PROV_MAX, utskickKo } from "@/lib/poc/klubbmejl";
import { beskurnaBilder } from "@/lib/poc/original";
import { pastDesigns } from "@/lib/poc/seasons";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Utskick" };

const SHOWN = 200;

function StatusPill({ draft }: { draft: Pick<ContentDraft, "status" | "sentAt"> }) {
  return draft.status === "skickat" ? <span className="m-marke m-gron">Skickat{draft.sentAt ? ` ${fmtWhen(draft.sentAt)}` : ""}</span> : <span className="m-marke">Utkast</span>;
}

function TextCard({ title, children, sub }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4">
      <p className="m-oga-utan">{title}</p>
      {sub ? <p className="mt-2 text-[14px] font-semibold">{sub}</p> : null}
      <p className="mt-2 whitespace-pre-wrap text-[14px] leading-relaxed [overflow-wrap:anywhere]">{children}</p>
    </div>
  );
}

export default async function CraftOutbox({ searchParams }: { searchParams: Promise<{ design?: string; status?: string; utkast?: string }> }) {
  const p = await searchParams;
  const keep = (extra: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ design: p.design, status: p.status, ...extra }).filter((e): e is [string, string] => !!e[1]));
    return `/newwave/craft/utskick${q.size ? `?${q}` : ""}`;
  };
  await requireRole("craft", keep({ utkast: p.utkast }));
  const bolag = await aktivtBolag(keep({ utkast: p.utkast }));
  const status = (["utkast", "skickat"] as const).find((s) => s === p.status);

  let failed = false;
  let designs: Awaited<ReturnType<typeof draftDesigns>> = [];
  let drafts: ContentDraft[] = [];
  let published: Awaited<ReturnType<typeof pastDesigns>> = [];
  let left = 0;
  try {
    [designs, drafts, published, left] = await Promise.all([
      draftDesigns(bolag),
      listDrafts({ designId: p.design, status, limit: 5000, bolag }),
      pastDesigns(bolag),
      scenesLeft(),
    ]);
  } catch (e) {
    console.error("craft/utskick", e instanceof Error ? e.message : e);
    failed = true;
  }
  const design = designs.find((d) => d.designId === p.design);
  const selected = drafts.find((d) => d.id === p.utkast) ?? drafts[0] ?? null;
  const shown = drafts.slice(0, SHOWN);
  const [clubs, scenes, garments] = await Promise.all([
    Promise.all(shown.map((d) => pocClub(d.clubId).catch(() => null))).then((list) => new Map(list.flatMap((c) => (c ? [[c.id, c] as const] : [])))),
    scenePhotos(drafts.flatMap((d) => d.products.map((x) => x.id))).catch(() => new Map<string, string>()),
    garmentPhotos(drafts.flatMap((d) => d.products.map((x) => x.id))).catch(() => new Map<string, string>()),
  ]);
  const beskurna = selected ? await beskurnaBilder(selected.products.flatMap((x) => ([["miljo", scenes], ["plagg", garments]] as const).flatMap(([slag, m]) => (m.get(x.id) ? [{ slag, id: x.id, url: m.get(x.id)! }] : [])))).catch(() => new Set<string>()) : new Set<string>();
  const missing = [...new Set(drafts.flatMap((d) => d.products.map((x) => x.id)))].filter((id) => !scenes.get(id));
  const club = selected ? (clubs.get(selected.clubId) ?? (await pocClub(selected.clubId).catch(() => null))) : null;
  const files = selected ? draftUrls(selected.id) : null;
  // Materialet ruta för ruta, det som är godkänt och det som tappat sitt godkännande (krav 8.4), och om det blivit gammalt.
  const g = selected ? await godkannandenFor([selected]).catch(() => null) : null;
  const stampel = selected ? g?.stamplar.get(selected.id) : undefined;
  const rutor = selected && stampel ? await materialRutor(selected, stampel) : [];
  const godkanda = selected ? [...(g?.godkant.get(selected.id)?.keys() ?? [])] : [];
  const andrat = selected ? (g?.andrat.get(selected.id) ?? []) : [];
  // Hela designen när en är vald, annars bara klubbarna i listan.
  const iListan = p.design ? drafts : shown;
  const [vantar, gamla, markning] = await Promise.all([aiVantar(iListan).catch(() => new Map<string, string[]>()), gammalt(iListan).catch(() => new Map() as Awaited<ReturnType<typeof gammalt>>), markningFor(bolag)]);
  const attGodkanna = iListan.filter((d) => d.status === "utkast" && vantar.get(d.id)?.length);
  const gamlaKvar = iListan.filter((d) => gamla.get(d.id)?.skal.length && gamla.get(d.id)?.gar);
  const detGamla = selected ? gamla.get(selected.id) : undefined;
  const ai = { bilder: hasOpenAIKey("bilder", bolag), texter: hasOpenAIKey("texter", bolag) };
  // Mejlen: läget i miljön (utan adresser), designens kö och vad som redan skickats för det valda utkastet.
  const lage = mejlLage();
  const [ko, utskick] = await Promise.all([design ? utskickKo(design.designId).catch(() => null) : null, selected ? mejlUtskick([selected.id]).then((m) => m.get(selected.id)).catch(() => undefined) : undefined]);
  // Klumpen skickar inte utkast vars AI-innehåll väntar på godkännande (lib/poc/klubbmejl.ts).
  const vantarMedAdress = attGodkanna.filter((d) => d.mail.to.length).length;
  const attSkicka = Math.max(0, (ko?.kvar ?? 0) - vantarMedAdress);
  const total = designs.reduce((n, d) => n + d.drafts, 0);
  const sent = designs.reduce((n, d) => n + d.sent, 0);
  // Statusfiltrets tal: för den valda designen, annars för alla.
  const tal = design ? { alla: design.drafts, skickat: design.sent } : { alla: total, skickat: sent };
  const noEmail = design ? design.noEmail : designs.reduce((n, d) => n + d.noEmail, 0);
  const statusHref = (s?: "utkast" | "skickat") => keep({ status: s, utkast: undefined });

  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel="Utskick">
        {published.length ? (
          <Ruta knapp={{ label: "Skapa utkast" }} titel="Skapa utkast">
            <CreateDrafts designs={published.map((d) => ({ id: d.id, name: d.name, clubIds: d.clubIds }))} />
          </Ruta>
        ) : null}
      </Sidhuvud>

      {failed ? (
        <p role="alert" className="m-fel">
          Utkasten gick inte att läsa just nu.
        </p>
      ) : !total ? (
        <Kort>
          <p className="m-tomt border-t-0">
            Inga utkast än.{" "}
            <Link href="/newwave/craft/klubbkollektion" className="m-lank underline underline-offset-4">
              Publicera en klubbkollektion
            </Link>
          </p>
        </Kort>
      ) : (
        <>
          <div className="m-verktyg">
            <LankVal
              label="Design"
              value={design?.designId ?? ""}
              className="w-full sm:w-[300px]"
              options={[
                { value: "", label: "Alla designer", href: `/newwave/craft/utskick${status ? `?status=${status}` : ""}` },
                ...designs.map((d) => ({ value: d.designId, label: `${d.designName} · ${fmtN(d.drafts)}`, href: keep({ design: d.designId, utkast: undefined }) })),
              ]}
            />
            <nav className="m-filter" aria-label="Status">
              <Link href={statusHref()} aria-current={!status ? "page" : undefined}>
                Alla <small>{fmtN(tal.alla)}</small>
              </Link>
              <Link href={statusHref("utkast")} aria-current={status === "utkast" ? "page" : undefined}>
                Utkast <small>{fmtN(tal.alla - tal.skickat)}</small>
              </Link>
              <Link href={statusHref("skickat")} aria-current={status === "skickat" ? "page" : undefined}>
                Skickade <small>{fmtN(tal.skickat)}</small>
              </Link>
            </nav>
            <p className="m-dam lg:ml-auto">
              {noEmail ? <span className="text-[var(--m-danger)]">{fmtN(noEmail)} saknar e-post</span> : "Alla har e-post"} · {fmtN(scenes.size + garments.size)} AI-bilder
            </p>
          </div>

          {design ? (
            <div className="flex flex-wrap items-start gap-2">
              <Link href={`/newwave/craft/utskick/granska?design=${encodeURIComponent(design.designId)}`} className={`${attGodkanna.length ? "m-knapp" : "m-knapp-tyst"} m-liten`}>
                Granska alla klubbar{attGodkanna.length ? ` · ${fmtN(attGodkanna.length)} väntar` : ""}
              </Link>
              {ko ? <SendMail designId={design.designId} antal={lage.prov ? Math.min(attSkicka, PROV_MAX) : attSkicka} saknarAdress={ko.saknarAdress} vantar={vantarMedAdress} lage={lage} /> : null}
              {ai.bilder ? <SceneBulk ids={missing} left={left} label={`”${design.designName}”`} /> : null}
            </div>
          ) : null}

          {design && gamlaKvar.length > 1 ? (
            <Gammalt
              key={design.designId}
              designId={design.designId}
              antal={gamlaKvar.length}
              skal={[...new Set(gamlaKvar.flatMap((d) => gamla.get(d.id)!.skal))]}
              texter={gamlaKvar.some((d) => gamla.get(d.id)!.texter)}
              aiBilder={gamlaKvar.reduce((n, d) => n + gamla.get(d.id)!.aiBilder.length, 0)}
            />
          ) : null}

          <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
            <Kort rubrik={design ? design.designName : "Klubbar"} slut={<span className="m-antal">{fmtN(drafts.length)}</span>}>
              <ul>
                {shown.map((d) => {
                  const c = clubs.get(d.clubId);
                  const on = d.id === selected?.id;
                  return (
                    <li key={d.id}>
                      <Link
                        href={keep({ utkast: d.id })}
                        scroll={false}
                        aria-current={on ? "true" : undefined}
                        className={`m-rad m-rad-klick grid-cols-[30px_minmax(0,1fr)_auto] gap-3 py-2.5 sm:grid-cols-[30px_minmax(0,1fr)_auto_36px] ${on ? "bg-[var(--m-hov)]" : ""}`}
                      >
                        <Crest name={d.clubName} logo={c?.logo} colors={[c?.colors[0] ?? "#111111", c?.colors[1] ?? "#FFFFFF"]} size={30} />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{d.clubName}</span>
                          <span className="m-dam block truncate">
                            {design ? "" : `${d.designName} · `}
                            {d.mail.to.length ? `${d.products.length} produkter` : <span className="text-[var(--m-danger)]">e-post saknas</span>}
                          </span>
                        </span>
                        {gamla.get(d.id)?.skal.length ? <span className="m-marke m-orange">Gammalt</span> : d.status === "utkast" && vantar.get(d.id)?.length ? <span className="m-marke m-gul">Att godkänna</span> : <StatusPill draft={d} />}
                        <span className="hidden sm:block">
                          <Pil />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {drafts.length > shown.length ? (
                <p className="m-tomt">
                  Visar {SHOWN} av {fmtN(drafts.length)}.
                </p>
              ) : null}
              {!drafts.length ? <p className="m-tomt">Inga utkast.</p> : null}
            </Kort>

            {selected && files ? (
              <section className="m-kort grid min-w-0 gap-7 p-5 sm:p-7" aria-label={`Utkastet till ${selected.clubName}`}>
                <div className="flex min-w-0 items-start gap-3">
                  <Crest name={selected.clubName} logo={club?.logo} colors={[club?.colors[0] ?? "#111111", club?.colors[1] ?? "#FFFFFF"]} size={44} />
                  <div className="min-w-0 flex-1">
                    <h2 className="m-rubrik2 text-[20px]">
                      <span className="block truncate">{selected.clubName}</span>
                    </h2>
                    {/* En div, inte p: .nw sätter text-wrap på p och h1–h3 utanför lagren, så truncate fäster inte där. */}
                    <div className="m-dam truncate">
                      ”{selected.designName}”{selected.season ? ` · ${selected.season.label}` : ""} · uppdaterat {fmtWhen(selected.updatedAt)}
                    </div>
                  </div>
                  <StatusPill draft={selected} />
                </div>

                {detGamla?.skal.length ? detGamla.gar ? <Gammalt key={selected.id} designId={selected.designId} ids={[selected.id]} skal={detGamla.skal} texter={detGamla.texter} aiBilder={detGamla.aiBilder.length} /> : <p className="m-dam">{detGamla.skal.join(" · ")}</p> : null}

                <DraftActions
                  id={selected.id}
                  zip={files.zip}
                  zipAllt={files.zipAllt}
                  godkant={godkanda.length > 0}
                  vantar={vantar.get(selected.id)?.length ?? 0}
                  ai={ai.texter}
                  forHand={Boolean(selected.forHand?.texter)}
                  mail={mailText(selected.mail)}
                  status={selected.status}
                  rewritten={!!selected.ai}
                  klubb={selected.clubName}
                  till={selected.mail.to}
                  amne={selected.mail.subject}
                  lage={lage}
                  utskick={utskick ? { nar: fmtWhen(utskick.at), till: utskick.till, prov: utskick.prov } : undefined}
                />

                <div className="grid gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="m-oga-utan">Mejlet{selected.forHand?.mejl ? " · ändrat för hand" : ""}</h3>
                    {selected.status === "utkast" ? <AndraMejl key={selected.updatedAt} id={selected.id} amne={selected.mail.subject} text={selected.mail.body} andrat={Boolean(selected.forHand?.mejl)} /> : null}
                  </div>
                  <dl className="m-uppgifter">
                    <div>
                      <dt>Till</dt>
                      <dd>{selected.mail.to.length ? selected.mail.to.join(", ") : <span className="text-[var(--m-danger)]">E-post saknas i klubbregistret – lägg till mottagaren själv.</span>}</dd>
                    </div>
                    <div>
                      <dt>Ämne</dt>
                      <dd className="font-semibold">{selected.mail.subject}</dd>
                    </div>
                    <div>
                      <dt>Bilaga</dt>
                      <dd>
                        {godkanda.length ? (
                          <a href={files.zip} download className="m-lank text-[15px] underline underline-offset-4">
                            Paketet med det godkända (zip)
                          </a>
                        ) : (
                          "Inget är godkänt än"
                        )}
                      </dd>
                    </div>
                  </dl>
                  <p className="whitespace-pre-wrap rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 text-[14px] leading-relaxed [overflow-wrap:anywhere]">{selected.mail.body}</p>
                </div>

                <div id="texter" className="grid scroll-mt-6 gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="m-oga-utan">Texterna{selected.forHand?.texter ? " · ändrade för hand" : ""}</h3>
                    <AndraTexter key={selected.updatedAt} id={selected.id} texts={selected.texts} andrat={Boolean(selected.forHand?.texter)} ai={Boolean(selected.ai)} />
                  </div>
                  <div className="grid gap-2 xl:grid-cols-2">
                    <TextCard title="Instagram">{selected.texts.instagram}</TextCard>
                    <TextCard title="Facebook">{selected.texts.facebook}</TextCard>
                    <div className="grid gap-1.5 xl:col-span-2">
                      <TextCard title="Nyhetsbrev" sub={selected.texts.newsletter.subject}>
                        {selected.texts.newsletter.body}
                      </TextCard>
                      <a href={files.newsletter} target="_blank" rel="noreferrer" className="m-lank justify-self-start px-1 text-[13px] underline underline-offset-4">
                        Nyhetsbrevet som e-postmall ↗
                      </a>
                    </div>
                  </div>
                </div>

                <MaterialGodkann id={selected.id} designId={selected.designId} klubb={selected.clubName} rutor={rutor} godkanda={godkanda} andrat={andrat} markning={markning} />

                <div className="grid gap-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="m-oga-utan">Produkter och AI-bilder</h3>
                    {ai.bilder ? <p className="m-dam">{left} kvar den här timmen</p> : null}
                  </div>
                  <ul className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
                    {selected.products.map((x) => (
                      <SceneCard key={`${x.id}|${scenes.get(x.id)}|${garments.get(x.id)}`} product={x} scene={scenes.get(x.id)} garment={garments.get(x.id)} beskurna={(["miljo", "plagg"] as const).filter((slag) => beskurna.has(`${slag}:${x.id}`))} markning={markning} ai={ai.bilder} filer={`/api/v1/craft/innehall/${selected.id}/filer`} />
                    ))}
                  </ul>
                  {ai.bilder ? <SceneBulk ids={selected.products.map((x) => x.id).filter((id) => !scenes.get(id))} left={left} label={selected.clubName} /> : null}
                </div>
              </section>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
