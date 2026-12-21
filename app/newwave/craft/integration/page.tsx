import { Anropslogg } from "@/components/koppling/Anropslogg";
import { Larm } from "@/components/koppling/Larm";
import { MerchPanel } from "@/components/nwg/MerchPanel";
import { anropslogg, loggDagar } from "@/lib/nwg/anropslogg";
import { aktivtBolag, CRAFT } from "@/lib/konto/bolag";
import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { RunHubButton } from "@/components/poc/craft/integration/RunHubButton";
import { Empty, Failed, Pill, relative, Section, Stats, type Tone, when } from "@/components/poc/craft/integration/parts";
import { AutoRefresh } from "@/components/poc/craft/OrderControls";
import { requireRole } from "@/lib/poc/auth";
import { BARA_KLUBBFLODET } from "@/lib/poc/urval";
import { DEFAULT_FILE_TTL_H, DEFAULT_PUBLIC_BASE_URL, hubConfig } from "@/lib/poc/hub/config";
import { eventSummary, type InboxStatus, type NoticeKey } from "@/lib/poc/hub/inbox";
import { outboxSummary } from "@/lib/poc/hub/outbox";
import { productSummary } from "@/lib/poc/hub/products";
import { stockSummary } from "@/lib/poc/hub/stock";
import type { OutboxKind, OutboxStatus } from "@/lib/poc/hub/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Integration" };

/** Varje del läses för sig, så att ett fel i en av dem inte tar ner hela sidan. */
async function safe<T>(what: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    console.error(`craft/integration ${what}`, e instanceof Error ? e.message : e);
    return null;
  }
}

const OUTBOX_TONE: Record<OutboxStatus, Tone> = { väntar: "gul", skickad: "grön", misslyckad: "röd", stoppad: "grå" };
const KIND: Record<OutboxKind, string> = { "order.submit": "Order", "order.cancel": "Avbokning" };
const INBOX_TONE: Record<InboxStatus, Tone> = { behandlas: "blå", behandlad: "grön", avvisad: "röd", ogiltig: "röd", misslyckad: "gul" };
const EVENT_NAME: Record<string, string> = { "order.status": "Orderstatus", "stock.updated": "Lager", "product.upsert": "Produkter", "product.delete": "Borttagna produkter" };
const NOTICE_NAME: Record<NoticeKey, string> = {
  "anrop.signatur": "Fel signatur",
  "anrop.storlek": "För stort anrop",
  "anrop.format": "Fel format",
  "anrop.stängd": "Webhooken stängd",
  "händelse.avvisad": "Avvisade händelser",
  "händelse.ogiltig": "Ogiltiga händelser",
  "händelse.misslyckad": "Tillfälliga fel",
};
const SOURCE_NAME = { hubb: "New Waves hubb", import: "Crafts importerade produktdata", platshållare: "Platshållarna" } as const;

const orderHref = (number: string) => `/newwave/craft/ordrar/${encodeURIComponent(number)}`;

export default async function CraftIntegration({ searchParams }: { searchParams: Promise<{ design?: string | string[] }> }) {
  await requireRole("craft", "/newwave/craft/integration");
  // Hubben är Crafts orderflöde; andra bolag ser bara kopplingen till New Waves Merch API.
  const bolag = await aktivtBolag("/newwave/craft/integration");
  const craft = bolag === CRAFT;
  const { design } = await searchParams;
  const logg = await safe("anropen", () => anropslogg(bolag));
  const cfg = hubConfig();
  // Demoflödets hubb läses bara när den visas.
  const [outbox, events, stock, products] = BARA_KLUBBFLODET || !craft
    ? [null, null, null, null]
    : await Promise.all([safe("utkorgen", () => outboxSummary(15)), safe("händelserna", () => eventSummary(20)), safe("lagret", () => stockSummary()), safe("produkterna", () => productSummary())]);
  const http = cfg.mode === "http";
  const webhookUrl = `${cfg.publicBaseUrl}/api/v1/hub/webhook`;
  const prod = process.env.NODE_ENV === "production";

  // Inställningarna: bara om de är satta, aldrig deras värden.
  const settings: { name: string; state: string; tone: Tone; text: string }[] = [
    { name: "HUB_MODE", state: http ? "http" : "simulerad", tone: http ? "blå" : "grå", text: http ? "Ordrarna går till New Waves hubb över HTTP." : "Hubben simuleras: ordrarna bekräftas direkt, som i demot." },
    { name: "HUB_API_URL", state: cfg.url ? "satt" : cfg.missing.includes("HUB_API_URL") ? "saknas" : "–", tone: cfg.url ? "grön" : http ? "röd" : "grå", text: "Hubbens adress." },
    { name: "HUB_API_KEY", state: cfg.hasKey ? "satt" : http ? "saknas" : "–", tone: cfg.hasKey ? "grön" : http ? "röd" : "grå", text: "Nyckeln till hubben." },
    {
      name: "HUB_AUTH_HEADER",
      state: cfg.missing.includes("HUB_AUTH_HEADER") ? "ogiltig" : cfg.authHeader.toLowerCase() === "authorization" ? "standard" : "satt",
      tone: cfg.missing.includes("HUB_AUTH_HEADER") ? "röd" : "grå",
      text: cfg.bearer ? "Nyckeln skickas som Authorization: Bearer." : "Nyckeln skickas i en egen rubrik.",
    },
    {
      name: "HUB_WEBHOOK_SECRET",
      state: cfg.webhookSecret ? "satt" : "saknas",
      tone: cfg.webhookSecret ? "grön" : prod ? "röd" : "gul",
      text: cfg.webhookSecret ? "Hubbens händelser till oss måste vara signerade." : prod ? "Webhooken är stängd tills hemligheten är satt." : "Webhooken tar emot osignerade händelser (bara vid utveckling).",
    },
    { name: "HUB_CRON_KEY", state: cfg.cronKey ? "satt" : "saknas", tone: cfg.cronKey ? "grön" : "grå", text: "Nyckeln för ett externt schema. Servern kör utkorgen själv varje minut ändå." },
    { name: "HUB_PULL", state: cfg.pull ? "på" : "av", tone: cfg.pull ? "blå" : "grå", text: cfg.pull ? "Vi hämtar lager och produkter från hubben själva." : "Lager och produkter kommer som händelser från hubben." },
    {
      name: "HUB_FILE_TTL_H",
      state: cfg.fileTtlHours === DEFAULT_FILE_TTL_H ? "standard" : "satt",
      tone: "grå",
      text: `Fillänkarna i ordrarna gäller i ${cfg.fileTtlHours % 24 === 0 ? `${cfg.fileTtlHours / 24} dygn` : `${cfg.fileTtlHours} timmar`}.`,
    },
    { name: "PUBLIC_BASE_URL", state: cfg.publicBaseUrl === DEFAULT_PUBLIC_BASE_URL ? "standard" : "satt", tone: "grå", text: "Sajtens adress i fillänkarna och webhookadressen." },
    { name: "ALERT_WEBHOOK_URL", state: cfg.alertWebhook ? "satt" : "saknas", tone: cfg.alertWebhook ? "grön" : "gul", text: cfg.alertWebhook ? "Larmen går till kanalen." : "Larmen skrivs bara i serverns logg." },
  ];

  return (
    <div className="m-sida">
      <AutoRefresh seconds={15} />
      <Sidhuvud oga="Inställningar" titel="Integration" />

      <Larm bolag={bolag} />

      <MerchPanel design={typeof design === "string" ? design : undefined} />
      {logg ? <Anropslogg start={{ ...logg, dagar: loggDagar() }} /> : null}

      {/* Demoflödets hubb hör inte till klubbflödet och är dold när dashboarden bara visar det (lib/poc/urval.ts). */}
      {BARA_KLUBBFLODET || !craft ? null : (
        <>
          <Section title="Demoflödets hubb">
            <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              <div className="m-kort grid min-w-0 content-start gap-3 p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="m-rubrik2">{http ? "New Waves hubb" : "Simulerad hubb"}</p>
                  <Pill tone={cfg.ready ? "grön" : "röd"}>{cfg.ready ? "Klar" : "Inställningar saknas"}</Pill>
                </div>
                {http && !cfg.ready ? <p className="m-dam">Inget skickas till hubben förrän inställningarna är på plats. Ordrarna väntar i utkorgen under tiden.</p> : null}
                {cfg.problems.length ? (
                  <ul className="grid gap-1.5">
                    {cfg.problems.map((p) => (
                      <li key={p} className="rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-4 py-2.5 text-[13.5px] text-[var(--m-danger)]">
                        {p}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <div className="m-kort grid min-w-0 content-start gap-3 p-6">
                <p className="m-rubrik2">Till New Wave</p>
                <p className="break-all rounded-[var(--m-r-sm)] bg-[var(--m-falt)] px-4 py-2.5 font-mono text-[12.5px]">POST {webhookUrl}</p>
                <div className="flex flex-wrap gap-2">
                  <a href="/api/v1/hub/openapi" target="_blank" rel="noreferrer" className="m-knapp-tyst m-liten">
                    API-dokumentationen
                  </a>
                  <a href="/api/v1/hub/openapi?ladda=1" className="m-knapp-tyst m-liten">
                    Ladda ner (OpenAPI)
                  </a>
                </div>
              </div>
            </div>
          </Section>

          <Kort rubrik="Inställningar">
            <ul>
              {settings.map((s) => {
                // Det som behöver rättas (rött eller gult) står kvar på raden; resten syns när pekaren vilar på raden.
                const warn = s.tone === "röd" || s.tone === "gul";
                return (
                  <li key={s.name} title={warn ? undefined : s.text} className="m-rad min-h-[52px] grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-2.5 sm:grid-cols-[200px_110px_minmax(0,1fr)]">
                    <span className="truncate font-mono text-[12.5px]">{s.name}</span>
                    <span>
                      <Pill tone={s.tone}>{s.state}</Pill>
                    </span>
                    {warn ? <span className="m-dam col-span-2 sm:col-span-1">{s.text}</span> : null}
                  </li>
                );
              })}
            </ul>
          </Kort>

          <Section title="Utkorgen" aside={<RunHubButton disabled={!outbox} />}>
            {!outbox ? (
              <Failed what="Utkorgen" />
            ) : (
              <>
                <Stats
                  items={[
                    { label: "Väntar", value: outbox.counts.väntar, tone: outbox.counts.väntar ? "gul" : undefined, hint: outbox.oldestWaiting ? `äldsta ${relative(outbox.oldestWaiting.createdAt)}` : undefined },
                    { label: "Misslyckade", value: outbox.counts.misslyckad, tone: outbox.counts.misslyckad ? "röd" : undefined },
                    { label: "Skickade", value: outbox.counts.skickad },
                    {
                      label: "Ej bekräftade",
                      value: outbox.unconfirmed,
                      tone: outbox.unconfirmedOverAnHour ? "röd" : undefined,
                      hint: outbox.unconfirmedOverAnHour ? `${outbox.unconfirmedOverAnHour} över en timme` : "mottagna, väntar på hubben",
                    },
                  ]}
                />
                {outbox.lastError ? (
                  <p role="alert" className="rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-4 py-3 text-[13.5px] text-[var(--m-danger)]">
                    Senaste felet ({KIND[outbox.lastError.kind].toLowerCase()} för{" "}
                    <Link href={orderHref(outbox.lastError.orderNumber)} className="font-semibold underline underline-offset-2">
                      {outbox.lastError.orderNumber}
                    </Link>
                    , {when(outbox.lastError.at)}): {outbox.lastError.text}
                  </p>
                ) : null}
                {outbox.recent.length ? (
                  <Kort>
                    <div className="m-rad m-th hidden sm:grid sm:grid-cols-[minmax(0,180px)_150px_minmax(0,1fr)]">
                      <span>Order</span>
                      <span>Läge</span>
                      <span>Senast</span>
                    </div>
                    <ul>
                      {outbox.recent.map((i) => (
                        <li key={i.id} className="m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-2.5 sm:grid-cols-[minmax(0,180px)_150px_minmax(0,1fr)]">
                          <span className="flex min-w-0 items-center gap-2">
                            <Link href={orderHref(i.orderNumber)} className="font-semibold tabular-nums hover:underline">
                              {i.orderNumber}
                            </Link>
                            <span className="m-dam">{KIND[i.kind]}</span>
                          </span>
                          <span className="flex items-center gap-2">
                            <Pill tone={i.sending ? "blå" : OUTBOX_TONE[i.status]}>{i.sending ? "skickas" : i.status}</Pill>
                            <span className="m-dam tabular-nums">{i.attempts} försök</span>
                          </span>
                          <span className="m-dam col-span-2 truncate sm:col-span-1" title={i.lastError}>
                            {i.status === "skickad"
                              ? `${i.erpRef ? `${i.erpRef} · ` : ""}${when(i.sentAt)}`
                              : i.status === "väntar"
                                ? `nästa försök ${relative(i.nextAttemptAt)}${i.lastError ? ` · ${i.lastError}` : ""}`
                                : (i.lastError ?? when(i.updatedAt))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Kort>
                ) : (
                  <Empty>Utkorgen är tom.</Empty>
                )}
              </>
            )}
          </Section>

          <Section title="Händelser från hubben">
            {!events ? (
              <Failed what="Händelserna" />
            ) : (
              <>
                <Stats
                  items={[
                    { label: "Senaste dygnet", value: events.last24h },
                    { label: "Totalt (30 dygn)", value: events.total },
                    { label: "Fel", value: events.byStatus.avvisad + events.byStatus.ogiltig + events.byStatus.misslyckad, tone: events.problems.length ? "röd" : undefined },
                    { label: "Senaste", value: events.lastReceivedAt ? relative(events.lastReceivedAt) : "aldrig", hint: events.lastReceivedAt ? when(events.lastReceivedAt) : undefined },
                  ]}
                />
                {events.byType.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {events.byType.map((t) => (
                      <span key={t.type} className="m-etikett tracking-normal">
                        <span className="font-sans text-[12.5px] font-semibold text-[var(--m-ink)]">{EVENT_NAME[t.type] ?? t.type}</span>
                        <span className="tabular-nums">
                          {t.count}
                          {t.problems ? ` · ${t.problems} fel` : ""} · {when(t.lastAt)}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}
                {events.notices.length ? (
                  <ul className="grid gap-1.5">
                    {events.notices.map((n) => (
                      <li key={n.key} className={`rounded-[var(--m-r-sm)] px-4 py-2.5 text-[13.5px] ${n.key === "händelse.misslyckad" ? "bg-[var(--m-gul-bg)] text-[var(--m-gul)]" : "bg-[var(--m-danger-bg)] text-[var(--m-danger)]"}`}>
                        <span className="font-semibold">{NOTICE_NAME[n.key] ?? n.key}</span> · {n.count} {n.count === 1 ? "gång" : "gånger"}, senast {when(n.lastAt)}: {n.lastText}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {events.recent.length ? (
                  <Kort>
                    <ul>
                      {events.recent.map((e) => (
                        <li key={e.id} className="m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-2.5 sm:grid-cols-[200px_140px_minmax(0,1fr)]">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="m-dam font-mono text-[12px] tabular-nums">{when(e.lastReceivedAt)}</span>
                            <span className="font-semibold">{EVENT_NAME[e.type] ?? e.type}</span>
                          </span>
                          <span className="flex items-center gap-2">
                            <Pill tone={INBOX_TONE[e.status]}>{e.status}</Pill>
                            {e.deliveries > 1 ? <span className="m-dam tabular-nums">{e.deliveries} ggr</span> : null}
                          </span>
                          <span className="col-span-2 min-w-0 sm:col-span-1">
                            <span className="block truncate text-[14px]">{e.summary}</span>
                            {e.message && e.status !== "behandlad" ? <span className={`block truncate text-[12.5px] ${e.status === "misslyckad" ? "text-[var(--m-gul)]" : "text-[var(--m-danger)]"}`}>{e.message}</span> : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Kort>
                ) : (
                  <Empty>Inga händelser än.</Empty>
                )}
                {events.problems.some((p) => !events.recent.some((r) => r.id === p.id)) ? (
                  <details className="text-[13.5px]">
                    <summary className="m-lank cursor-pointer">Äldre fel</summary>
                    <ul className="mt-2 grid gap-1.5">
                      {events.problems
                        .filter((p) => !events.recent.some((r) => r.id === p.id))
                        .map((p) => (
                          <li key={p.id} className="rounded-[var(--m-r-sm)] bg-[var(--m-falt)] px-4 py-2.5">
                            <span className="font-semibold">{EVENT_NAME[p.type] ?? p.type}</span> · {p.status} · {when(p.lastReceivedAt)} · {p.summary}
                            {p.message ? <span className="block text-[var(--m-danger)]">{p.message}</span> : null}
                          </li>
                        ))}
                    </ul>
                  </details>
                ) : null}
              </>
            )}
          </Section>

          <div className="grid items-start gap-[14px] lg:grid-cols-2">
            <Section title="Lagret">
              {!stock ? (
                <Failed what="Lagret" />
              ) : !stock.tracked ? (
                <Empty>Hubben har inte skickat något lager än. Allt säljs utan gräns.</Empty>
              ) : (
                <div className="m-kort grid gap-3 p-6 text-[13.5px]">
                  <p className="m-dam">
                    Uppdaterat <span className="font-semibold text-[var(--m-ink)]">{when(stock.updatedAt)}</span>
                    {stock.lastFullAt ? ` · helt lager ${when(stock.lastFullAt)}` : " · inget helt lager än"}
                  </p>
                  <p className="flex flex-wrap gap-1.5">
                    <Pill tone="grå">{stock.tracked} artiklar</Pill>
                    <Pill tone="grå">{stock.rows} rader</Pill>
                    {stock.out ? <Pill tone="röd">{stock.out} slut</Pill> : null}
                    {stock.few ? <Pill tone="gul">{stock.few} få kvar</Pill> : null}
                    {stock.reserved ? <Pill tone="blå">{stock.reserved} reserverade</Pill> : null}
                  </p>
                  {stock.updates.length ? (
                    <ul className="grid gap-1">
                      {stock.updates.slice(0, 4).map((u) => (
                        <li key={`${u.at}-${u.rows}`} className="m-dam truncate">
                          <span className="font-mono text-[12px] tabular-nums">{when(u.at)}</span> · {u.full ? "helt lager" : "ändring"} · {u.message}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              )}
            </Section>

            <Section title="Produkterna">
              {!products ? (
                <Failed what="Produkterna" />
              ) : (
                <div className="m-kort grid gap-3 p-6 text-[13.5px]">
                  <p className="m-dam">
                    Från <span className="font-semibold text-[var(--m-ink)]">{SOURCE_NAME[products.source] ?? products.source}</span>
                    {products.updatedAt ? ` · ändrad ${when(products.updatedAt)}` : ""}
                  </p>
                  <p className="flex flex-wrap gap-1.5">
                    <Pill tone="grå">{products.catalog} i katalogen</Pill>
                    {products.count ? <Pill tone="grön">{products.count} från hubben</Pill> : null}
                    {products.inactive ? <Pill tone="grå">{products.inactive} säljs inte längre</Pill> : null}
                    {products.retired.length ? <Pill tone="grå">{products.retired.length} borttagna</Pill> : null}
                    {products.rejected.length ? <Pill tone="röd">{products.rejected.length} avvisade</Pill> : null}
                  </p>
                  {products.rejected.length ? (
                    <ul className="grid gap-1">
                      {products.rejected.slice(0, 4).map((r) => (
                        <li key={`${r.sku}-${r.at}`} className="truncate text-[var(--m-danger)]" title={r.reasons.join("; ")}>
                          <span className="font-semibold">{r.name ?? r.sku}</span> ({r.sku}): {r.reasons.join("; ")}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              )}
            </Section>
          </div>
        </>
      )}
    </div>
  );
}
