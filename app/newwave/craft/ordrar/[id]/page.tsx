import type { Metadata } from "next";
import { aktivtBolag } from "@/lib/konto/bolag";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Crest, fmtKr } from "@/components/newwave/craft/parts";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import { FilerIgen } from "@/components/koppling/FilerIgen";
import { OrderActions } from "@/components/poc/craft/OrderActions";
import { AutoRefresh } from "@/components/poc/craft/OrderControls";
import { ACTOR_NAME, fmtWhen, HubPill, hubLine, JobPill, OrderPill, PRODUCER_NAME } from "@/components/poc/craft/orderParts";
import { Shoplank } from "@/components/koppling/Shoplank";
import { kanal } from "@/lib/koppling/kanaler";
import { arEgenSku } from "@/lib/egna/ord";
import { personligText } from "@/lib/namn/regler";
import { requireRole } from "@/lib/poc/auth";
import { pocClub } from "@/lib/poc/build";
import { hubConfig } from "@/lib/poc/hub/config";
import { MAX_ATTEMPTS, outboxForOrder } from "@/lib/poc/hub/outbox";
import type { OutboxItem } from "@/lib/poc/hub/types";
import { trasigaFiler } from "@/lib/poc/orders";
import { customerRemoved } from "@/lib/poc/privacy";
import { getOrderView } from "@/lib/poc/store";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Craft · Order ${decodeURIComponent(id)}` };
}

/** Raderna på datorn: nummer, artikel, antal och à-pris, summa. */
const RADER = "sm:grid-cols-[28px_minmax(0,1fr)_112px_96px]";

/** Uppgifterna utan linje över den första. */
const UPPGIFTER = "m-uppgifter [&>div:first-child]:border-t-0";

export default async function CraftOrder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireRole("craft", `/newwave/craft/ordrar/${id}`);
  const bolag = await aktivtBolag(`/newwave/craft/ordrar/${id}`);
  const order = await getOrderView(decodeURIComponent(id), bolag).catch(() => null);
  if (!order) notFound();
  const [club, hubItems, kanalen] = await Promise.all([pocClub(order.clubId).catch(() => null), outboxForOrder(order.id).catch((): OutboxItem[] => []), order.channel === "intersport" ? null : kanal(order.channel, bolag).catch(() => null)]);
  const trasiga = await trasigaFiler(order.jobs.map((j) => j.id)).catch(() => []);
  const hub = hubConfig();
  const submit = hubItems.find((i) => i.kind === "order.submit");
  const removed = customerRemoved(order.customer) ? order.customer : null;
  const lineNo = new Map(order.lines.map((l, i) => [l.id, i + 1]));
  const jobs = new Map(order.jobs.map((j) => [j.id, j]));
  /** Jobbet en händelse gäller, när det inte redan framgår av vem som gjorde den. */
  const jobFor = (e: (typeof order.events)[number]) => {
    const job = e.jobId ? jobs.get(e.jobId) : undefined;
    return job && job.producer !== e.actor ? job : undefined;
  };
  // Samma regel som cancelOrder: inget jobb får ha börjat tillverkas eller skickats.
  const canCancel = order.status !== "avbruten" && !order.jobs.some((j) => j.status === "i produktion" || j.status === "skickad" || j.tracking);
  // Samma regel som resendToHub: ordern väntar på bekräftelse och skickas inte just nu.
  const canRetry = order.status === "mottagen" && !submit?.sending;
  // New Waves blankplagg har inget pris här (0 = priset sätts av New Wave, bara i den guidade demons provorder): raden
  // visas utan belopp i stället för "0 kr", och en order utan något pris alls säger vem som sätter det.
  const unpriced = order.lines.some((l) => !(l.unitSek > 0));
  const priced = order.totalSek > 0 || !unpriced;
  const qty = order.lines.reduce((n, l) => n + l.qty, 0);
  const clubName = club?.name ?? order.clubId;
  const facts: { label: string; value: React.ReactNode }[] = [
    { label: "Summa", value: priced ? fmtKr(order.totalSek) : "Sätts av New Wave" },
    {
      label: "Affärssystem",
      value: order.erpRef ? (
        <span className="font-mono text-[13.5px]">{order.erpRef}</span>
      ) : submit?.status === "misslyckad" ? (
        <span className="text-[var(--m-danger)]">Kom inte fram</span>
      ) : order.status === "avbruten" ? (
        "–"
      ) : (
        "Väntar på bekräftelse"
      ),
    },
    { label: "Kanal", value: `${order.channel === "intersport" ? "Intersport" : (kanalen?.namn ?? order.channel)}${order.externalRef ? ` · ${order.externalRef}` : ""}` },
    { label: "Lagd", value: fmtWhen(order.createdAt) },
    {
      label: "Klubb",
      value: (
        <span className="grid min-w-0 gap-1">
          <span className="flex min-w-0 items-center gap-2.5">
            <Crest name={clubName} logo={club?.logo} colors={[club?.colors[0] ?? "#111111", club?.colors[1] ?? "#FFFFFF"]} size={24} />
            <span className="truncate font-semibold">{clubName}</span>
          </span>
          <Shoplank clubId={order.clubId} className="m-lank justify-self-start text-[13px] underline underline-offset-4">
            Klubbens shop ↗
          </Shoplank>
        </span>
      ),
    },
  ];

  return (
    <div className="m-sida">
      <AutoRefresh />
      {/* Sidhuvudet (mallen), med den lilla raden som länk tillbaka till ordrarna. */}
      <header className="m-huvud">
        <div>
          <Link href="/newwave/craft/ordrar" className="m-oga no-underline hover:text-[var(--m-ink)]">
            Ordrar
          </Link>
          <h1 className="m-rubrik tabular-nums">{order.number}</h1>
        </div>
        <div className="m-knappar">
          <OrderPill status={order.status} />
        </div>
      </header>

      {order.status === "avbruten" ? (
        <p role="status" className="rounded-[var(--m-r)] bg-[var(--m-danger-bg)] px-6 py-4 text-[14px] text-[var(--m-danger)]">
          <span className="font-semibold">Avbruten.</span> {order.cancelReason ? `Orsak: ${order.cancelReason}` : "Ingen orsak angavs."}
        </p>
      ) : null}

      {trasiga.length ? <FilerIgen orderId={order.id} fel={trasiga.map((t) => t.text)} /> : null}

      <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1.55fr)_minmax(320px,1fr)]">
        <div className="grid min-w-0 gap-[14px]">
          <Kort
            rubrik="Rader"
            slut={
              <span className="m-oga-utan m-num">
                {qty} st{priced ? ` · ${fmtKr(order.totalSek)}` : ""}
              </span>
            }
          >
            <div className={`m-rad m-th hidden sm:grid ${RADER}`}>
              <span>Nr</span>
              <span>Artikel</span>
              <span className="text-right">Antal</span>
              <span className="text-right">Summa</span>
            </div>
            <ul>
              {order.lines.map((l, i) => (
                <li key={l.id} className={`m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-3 ${RADER}`}>
                  <span className="m-dam hidden font-mono tabular-nums sm:block">{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{l.title}</span>
                    {l.personlig ? <span className="block truncate font-semibold text-[var(--m-accent)]" data-radnamn>{personligText(l.personlig)}</span> : null}
                    <span className="m-dam block truncate">
                      <span className="font-mono text-[12.5px]">{l.sku}</span> · {l.size ?? "One size"} · {l.kind === "halsduk" ? "stickas" : arEgenSku(l.sku) ? "egen produkt" : "trycks"}
                      {l.unitSek > 0 ? "" : " · pris sätts av New Wave"}
                    </span>
                  </span>
                  <span className="m-dam text-right tabular-nums">{l.unitSek > 0 ? `${l.qty} × ${fmtKr(l.unitSek)}` : `${l.qty} st`}</span>
                  {priced ? <span className="col-span-2 text-right font-semibold tabular-nums sm:col-span-1">{l.unitSek > 0 ? fmtKr(l.qty * l.unitSek) : ""}</span> : <span className="hidden sm:block" />}
                </li>
              ))}
              {priced && order.shipping ? (
                <li className="m-rad min-h-[48px] grid-cols-[minmax(0,1fr)_auto]">
                  <span className="m-dam">Frakt · {order.shipping.label}</span>
                  <span className="tabular-nums">{fmtKr(order.shipping.priceSek)}</span>
                </li>
              ) : null}
              <li className="m-rad min-h-[56px] grid-cols-[minmax(0,1fr)_auto]">
                <span className="m-oga-utan">Totalt</span>
                <span className="font-semibold tabular-nums">{priced ? fmtKr(order.totalSek) : "Pris sätts av New Wave"}</span>
              </li>
            </ul>
          </Kort>

          <Kort rubrik="Jobb" slut={order.jobs.length ? <span className="m-antal">{order.jobs.length}</span> : null}>
            {order.jobs.length ? (
              <ul>
                {order.jobs.map((j) => (
                  <li key={j.id} className="m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-3 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_120px]">
                    <span className="min-w-0">
                      <span className="block font-semibold">{PRODUCER_NAME[j.producer]}</span>
                      <span className="m-dam block">
                        Rad {j.lineIds.map((lid) => lineNo.get(lid)).filter(Boolean).join(", ")} · {fmtWhen(j.updatedAt)}
                      </span>
                    </span>
                    <span className="col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                      <span className="m-oga-utan block">Spårning</span>
                      <span className="block truncate font-mono text-[13px]">{j.tracking ?? "–"}</span>
                    </span>
                    <span className="col-start-2 row-start-1 justify-self-end sm:col-start-3">
                      <JobPill status={j.status} />
                    </span>
                    {j.note ? (
                      <p className={`col-span-full rounded-[var(--m-r-sm)] px-4 py-2.5 text-[13.5px] ${j.status === "fel" ? "bg-[var(--m-danger-bg)] text-[var(--m-danger)]" : "bg-[var(--m-falt)]"}`}>
                        <span className="m-oga-utan block text-inherit">Anteckning</span>
                        {j.note}
                      </p>
                    ) : null}
                    {j.files.length ? (
                      <details className="col-span-full text-[13.5px]">
                        <summary className="m-lank cursor-pointer">{j.files.length} produktionsfiler</summary>
                        <ul className="mt-2 grid gap-1">
                          {j.files.map((f) => (
                            <li key={f.name} className="m-dam truncate font-mono text-[12.5px]" title={f.name}>
                              <a className="hover:text-[var(--m-ink)] hover:underline" href={`/api/v1/orders/${encodeURIComponent(order.id)}/filer?jobb=${encodeURIComponent(j.id)}&namn=${encodeURIComponent(f.name)}`} download={f.name}>
                                {f.label}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-tomt">Inga jobb än.</p>
            )}
          </Kort>

          <Kort rubrik="New Waves hubb" slut={<span className="m-marke">{hub.mode === "simulerad" ? "Simulerad" : "Riktig hubb"}</span>}>
            {hub.mode === "http" && !hub.ready ? (
              <p role="alert" className="m-fel border-t border-[var(--m-line)] px-6 py-4">
                Hubben är inte inställd ({hub.missing.join(", ")} saknas eller är fel). Ordrarna väntar i utkorgen tills det är rättat.
              </p>
            ) : null}
            {hubItems.length ? (
              <ul>
                {hubItems.map((i) => (
                  <li key={i.id} className="m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-2 py-3">
                    <span className="min-w-0">
                      <span className="block font-semibold">{i.kind === "order.submit" ? "Ordern" : "Avbokningen"}</span>
                      <span className="m-dam block">{hubLine(i, order.erpRef, MAX_ATTEMPTS)}</span>
                    </span>
                    <HubPill item={i} />
                    {i.lastError && (i.status === "väntar" || i.status === "misslyckad") ? (
                      <p className="col-span-full rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-4 py-2.5 text-[13.5px] text-[var(--m-danger)]">
                        <span className="m-oga-utan block text-inherit">Senaste fel{i.lastErrorAt ? ` · ${fmtWhen(i.lastErrorAt)}` : ""}</span>
                        <span className="block break-words">{i.lastError}</span>
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-tomt">{order.erpRef ? "Skickad innan utkorgen mot hubben fanns." : "Ordern ligger inte i utkorgen."}</p>
            )}
          </Kort>

          <Kort rubrik="Händelser">
            {order.events.length ? (
              <ol>
                {order.events.map((e) => (
                  <li key={e.id} className="m-rad min-h-[56px] grid-cols-[96px_minmax(0,1fr)] items-baseline gap-x-4 sm:grid-cols-[120px_minmax(0,1fr)]">
                    <span className="m-dam font-mono text-[12px] tabular-nums">{fmtWhen(e.at)}</span>
                    <span className="text-[14px]">
                      <span className="font-semibold">{ACTOR_NAME[e.actor] ?? e.actor}</span>
                      {jobFor(e) ? <span className="text-[var(--m-muted)]"> · {PRODUCER_NAME[jobFor(e)!.producer].toLowerCase()}s jobb</span> : null} · {e.text}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="m-tomt">Inga händelser än.</p>
            )}
          </Kort>
        </div>

        <div className="grid min-w-0 gap-[14px] lg:sticky lg:top-6">
          <OrderActions orderId={order.id} canCancel={canCancel} canRetry={canRetry} />

          <section className="m-kort px-6 py-3">
            <dl className={UPPGIFTER}>
              {facts.map((f) => (
                <div key={f.label}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="m-kort px-6 pb-3 pt-5">
            <h2 className="m-rubrik2 mb-2">Kunden</h2>
            {removed ? (
              <p className="m-dam pb-2">Kunduppgifterna är borttagna ({fmtWhen(removed.removedAt)}).</p>
            ) : (
              <dl className="m-uppgifter">
                <div>
                  <dt>Namn</dt>
                  <dd>{order.customer.name}</dd>
                </div>
                {order.customer.email ? (
                  <div>
                    <dt>E-post</dt>
                    <dd>{order.customer.email}</dd>
                  </div>
                ) : null}
                {order.customer.phone ? (
                  <div>
                    <dt>Telefon</dt>
                    <dd>{order.customer.phone}</dd>
                  </div>
                ) : null}
                {order.customer.address ? (
                  <div>
                    <dt>Adress</dt>
                    <dd>{order.customer.address}</dd>
                  </div>
                ) : null}
              </dl>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
