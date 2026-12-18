import type { Metadata } from "next";
import { aktivtBolag } from "@/lib/konto/bolag";
import Link from "next/link";
import { Crest, fmtKr, fmtN } from "@/components/newwave/craft/parts";
import { Pil } from "@/components/newwave/craft/mall";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { AutoRefresh, ClubFilter } from "@/components/poc/craft/OrderControls";
import { fmtTime, fmtWhen, ORDER_STATUSES, OrderPill } from "@/components/poc/craft/orderParts";
import { requireRole } from "@/lib/poc/auth";
import { pocClub } from "@/lib/poc/build";
import { submitStates } from "@/lib/poc/hub/outbox";
import type { OutboxItem } from "@/lib/poc/hub/types";
import { customerRemoved } from "@/lib/poc/privacy";
import { listOrders } from "@/lib/poc/store";
import type { OrderView } from "@/lib/poc/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Ordrar" };

const SIDA = "/newwave/craft/ordrar";
/** Kolumnerna på datorn: order, klubb, lagd, summa, affärssystemet, status och pilen. Fasta bredder, eftersom varje rad är ett eget rutnät. */
const KOLUMNER = "lg:grid-cols-[100px_minmax(0,1.3fr)_100px_128px_minmax(0,1fr)_116px_36px]";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fold = (s: string) => s.toLocaleLowerCase("sv-SE");

/** Affärssystemets ordernummer, eller var ordern är på väg dit (utkorgen mot New Waves hubb). */
function erpText(o: OrderView, item: OutboxItem | undefined): { text: string; bad?: boolean } {
  if (o.erpRef) return { text: o.erpRef };
  if (o.status === "avbruten") return { text: "–" };
  if (!item) return { text: "väntar" };
  if (item.sending) return { text: "skickas" };
  if (item.status === "misslyckad") return { text: "kom inte fram", bad: true };
  if (item.status === "skickad") return { text: "mottagen, obekräftad" };
  if (item.lastError) return { text: `nytt försök ${fmtTime(item.nextAttemptAt).slice(0, 5)}`, bad: true };
  return { text: "väntar" };
}

const Lupp = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4 4" strokeLinecap="round" />
  </svg>
);

export default async function CraftOrders({ searchParams }: { searchParams: Promise<{ status?: string; klubb?: string; q?: string }> }) {
  const p = await searchParams;
  const sok = (p.q ?? "").trim().slice(0, 80);
  const here = new URLSearchParams({ ...(p.status ? { status: p.status } : {}), ...(p.klubb ? { klubb: p.klubb } : {}), ...(sok ? { q: sok } : {}) });
  await requireRole("craft", `${SIDA}${here.size ? `?${here}` : ""}`);
  const bolag = await aktivtBolag(SIDA);
  const status = ORDER_STATUSES.find((s) => s === p.status);
  let orders: OrderView[] = [];
  let failed = false;
  try {
    orders = await listOrders({ bolag, limit: 1000 });
  } catch (e) {
    console.error("craft/ordrar", e instanceof Error ? e.message : e);
    failed = true;
  }
  const hubStates = await submitStates(orders.map((o) => o.id)).catch(() => new Map<string, OutboxItem>());
  const clubIds = [...new Set(orders.map((o) => o.clubId))];
  const clubs = new Map((await Promise.all(clubIds.map((id) => pocClub(id).catch(() => null)))).flatMap((c) => (c ? [[c.id, c] as const] : [])));
  const klubb = p.klubb && clubIds.includes(p.klubb) ? p.klubb : "";
  // Sökningen: ordernumret, klubben, kunden eller affärssystemets nummer.
  const ord = fold(sok).split(/\s+/).filter(Boolean);
  const traff = (o: OrderView) => {
    if (!ord.length) return true;
    const text = fold([o.number, clubs.get(o.clubId)?.name ?? o.clubId, o.customer.name, o.customer.email, o.erpRef, o.externalRef].filter(Boolean).join(" "));
    return ord.every((w) => text.includes(w));
  };
  // Statusfiltrets tal räknas på det klubben och sökningen ger.
  const urval = orders.filter((o) => (!klubb || o.clubId === klubb) && traff(o));
  const shown = urval.filter((o) => !status || o.status === status);
  const qs = (s?: string) => {
    const q = new URLSearchParams({ ...(s ? { status: s } : {}), ...(klubb ? { klubb } : {}), ...(sok ? { q: sok } : {}) });
    return `${SIDA}${q.size ? `?${q}` : ""}`;
  };
  const salt = orders.filter((o) => o.status !== "avbruten").reduce((s, o) => s + o.totalSek, 0);

  return (
    <div className="m-sida">
      <AutoRefresh />
      <Sidhuvud oga="Försäljning" titel="Ordrar">
        <div className="text-right">
          <p className="m-oga-utan">Sålt</p>
          <p className="m-tal m-num mt-1.5 text-[26px]">{fmtKr(salt)}</p>
        </div>
      </Sidhuvud>

      <div className="m-verktyg">
        {/* Telefonen: filtret rullar i sidled i stället för att bli tre rader. */}
        <nav className="m-filter max-w-full flex-nowrap overflow-x-auto [scrollbar-width:none] sm:flex-wrap" aria-label="Status">
          <Link href={qs()} aria-current={!status ? "page" : undefined} className="shrink-0">
            Alla <small>{fmtN(urval.length)}</small>
          </Link>
          {/* Ett läge utan ordrar visas inte, utom när det är valt. */}
          {ORDER_STATUSES.map((s) => [s, urval.filter((o) => o.status === s).length] as const)
            .filter(([s, n]) => n || status === s)
            .map(([s, n]) => (
              <Link key={s} href={qs(s)} aria-current={status === s ? "page" : undefined} className="shrink-0">
                {cap(s)} <small>{fmtN(n)}</small>
              </Link>
            ))}
        </nav>
        <div className="flex w-full flex-wrap items-center gap-2 lg:ml-auto lg:w-auto lg:flex-nowrap">
          <form action={SIDA} role="search" className="m-sok w-full sm:w-[260px]">
            <Lupp />
            {status ? <input type="hidden" name="status" value={status} /> : null}
            {klubb ? <input type="hidden" name="klubb" value={klubb} /> : null}
            <input name="q" defaultValue={sok} placeholder="Sök order, klubb eller kund" aria-label="Sök order, klubb eller kund" className="text-[16px] sm:text-[14px]" />
          </form>
          <ClubFilter clubs={clubIds.map((id) => ({ id, name: clubs.get(id)?.name ?? id })).sort((a, b) => a.name.localeCompare(b.name, "sv"))} value={klubb} status={status} q={sok || undefined} />
        </div>
      </div>

      {failed ? (
        <p role="alert" className="m-fel">
          Ordrarna gick inte att läsa just nu.
        </p>
      ) : (
        <Kort>
          <div className={`m-rad m-th hidden lg:grid ${KOLUMNER}`}>
            <span>Order</span>
            <span>Klubb</span>
            <span>Lagd</span>
            <span className="text-right">Summa</span>
            <span>Affärssystem</span>
            <span>Status</span>
            <span />
          </div>
          {!shown.length ? (
            <p className="m-tomt">
              {orders.length ? (
                "Inga ordrar matchar."
              ) : (
                <>
                  Inga ordrar än.{" "}
                  <Link href="/newwave/craft/klubbkollektion" className="m-lank underline underline-offset-4">
                    Publicera en klubbkollektion
                  </Link>
                </>
              )}
            </p>
          ) : (
            <ul>
              {shown.map((o) => {
                const club = clubs.get(o.clubId);
                const namn = club?.name ?? o.clubId;
                const erp = erpText(o, hubStates.get(o.id));
                // New Waves blankplagg har inget pris här (0): då står det vem som sätter priset, inte "0 kr".
                const summa = o.totalSek > 0 || o.lines.every((l) => l.unitSek > 0) ? fmtKr(o.totalSek) : "Sätts av New Wave";
                const jobbfel = o.status !== "avbruten" && o.jobs.some((j) => j.status === "fel");
                const under = o.status === "avbruten" && o.cancelReason ? { text: `Avbruten: ${o.cancelReason}`, fel: true } : customerRemoved(o.customer) ? { text: "Kunduppgifterna borttagna" } : null;
                return (
                  <li key={o.id}>
                    <Link href={`${SIDA}/${encodeURIComponent(o.number)}`} className={`m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px] gap-y-1 py-3 ${KOLUMNER}`}>
                      <span className="col-start-1 row-start-1 truncate font-semibold tabular-nums">{o.number}</span>
                      <span className="col-span-2 col-start-1 row-start-2 hidden min-w-0 items-center gap-3 lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:flex">
                        <Crest name={namn} logo={club?.logo} colors={[club?.colors[0] ?? "#111111", club?.colors[1] ?? "#FFFFFF"]} size={30} />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{namn}</span>
                          {under ? <span className={`block truncate text-[12.5px] ${under.fel ? "text-[var(--m-danger)]" : "text-[var(--m-muted)]"}`}>{under.text}</span> : null}
                        </span>
                      </span>
                      {/* Telefonen: klubben, dagen och summan på andra raden. */}
                      <span className="m-dam col-span-3 col-start-1 row-start-2 truncate lg:hidden">
                        {namn} · {fmtWhen(o.createdAt)} · {summa}
                      </span>
                      <span className="m-dam hidden lg:col-start-3 lg:row-start-1 lg:block">{fmtWhen(o.createdAt)}</span>
                      <span className={`hidden whitespace-nowrap text-right tabular-nums lg:col-start-4 lg:row-start-1 lg:block ${o.totalSek > 0 ? "font-semibold" : "m-dam"}`}>{summa}</span>
                      <span className={`hidden truncate font-mono text-[12.5px] lg:col-start-5 lg:row-start-1 lg:block ${erp.bad ? "text-[var(--m-danger)]" : "text-[var(--m-muted)]"}`}>{erp.text}</span>
                      <span className="col-start-2 row-start-1 flex flex-wrap items-center justify-end gap-1.5 lg:col-start-6 lg:justify-start">
                        <OrderPill status={o.status} />
                        {jobbfel ? <span className="m-marke m-rod">Jobbfel</span> : null}
                      </span>
                      <span className="col-start-3 row-start-1 lg:col-start-7">
                        <Pil />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Kort>
      )}
    </div>
  );
}
