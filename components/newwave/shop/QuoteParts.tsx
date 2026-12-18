import { nwProduct } from "@/lib/newwave/catalog";
import { colorName } from "@/lib/newwave/colors";
import { designSummary } from "@/lib/newwave/marking";
import { ORDER_FLOW, QUOTE_FLOW, STATUS_LABEL, fmtWhen, sek, type Quote, type QuoteStatus } from "@/lib/newwave/reseller";
import { LineStudio } from "./QuoteActions";
import { LineMock } from "./ProductMock";

/** Lägets märke i dashboarderna (mallen, globals.css). */
const MARKE: Record<QuoteStatus, string> = {
  ny: "m-bla",
  skickad: "m-rosa",
  godkänd: "m-lila",
  produktion: "m-orange",
  levererad: "m-gron",
  nekad: "m-gra",
};

export function StatusPill({ status, direct, label }: { status: QuoteStatus; direct?: boolean; label?: string }) {
  return <span className={`m-marke ${MARKE[status]}`}>{label ?? (direct && status === "godkänd" ? "Beställd" : STATUS_LABEL[status])}</span>;
}

/**
 * Var offerten är på väg: kund, återförsäljare och New Wave. En direktbeställning hoppar över offertstegen. `mall` ger
 * dashboardens utseende; utan den ser den ut som i kundens butik.
 */
export function QuoteFlow({ status, direct, mall }: { status: QuoteStatus; direct?: boolean; mall?: boolean }) {
  const flow = direct ? ORDER_FLOW : QUOTE_FLOW;
  const at = status === "nekad" ? 1 : flow.findIndex((s) => s.id === status);
  const c = mall
    ? { klar: "bg-[var(--m-accent)]", nekad: "bg-[var(--m-line-2)]", kvar: "bg-[var(--m-line)]", text: "font-semibold text-[var(--m-ink)]", tyst: "text-[var(--m-muted)]" }
    : { klar: "bg-[#1D1D1F]", nekad: "bg-[#C9C9CE]", kvar: "bg-[#E5E5EA]", text: "font-semibold text-[#1D1D1F]", tyst: "text-[#8E8E93]" };
  return (
    <ol className={`grid gap-1.5 ${direct ? "grid-cols-3" : "grid-cols-5"}`} aria-label={direct ? "Orderns steg" : "Offertens steg"}>
      {flow.map((s, i) => (
        <li key={s.id} className="min-w-0" aria-current={i === at ? "step" : undefined}>
          <span className={`block h-1.5 rounded-full ${i <= at ? (status === "nekad" && i === at ? c.nekad : c.klar) : c.kvar}`} />
          <span className={`mt-1.5 block truncate text-[11.5px] ${i <= at ? c.text : c.tyst}`}>{s.label}</span>
          <span className={`block truncate text-[11px] ${c.tyst}`}>{s.who}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * `edit` ger återförsäljaren en knapp per rad som öppnar designstudion. `mall` ger dashboardens utseende: raderna och
 * summan står direkt i ett kort (mallen), med produktbilderna hela.
 */
export function QuoteLines({ quote, cost, edit, mall }: { quote: Pick<Quote, "lines" | "totalSek" | "costSek">; cost?: boolean; edit?: { quoteId: string; markup: number }; mall?: boolean }) {
  const c = mall
    ? {
        lista: "",
        rad: "flex gap-4 border-t border-[var(--m-line)] px-6 py-5",
        bild: "h-24 w-24 shrink-0 rounded-[var(--m-r-sm)] sm:h-28 sm:w-28",
        tyst: "text-[var(--m-muted)]",
        storlek: "m-etikett px-2.5 py-1.5",
        marginal: "text-[var(--m-gron)]",
        korrektur: "m-bild h-12 w-12 p-0.5",
        summa: "border-t border-[var(--m-line)] px-6 py-5",
        totalt: "m-tal text-[26px]",
        ruta: "mt-3 flex items-baseline justify-between gap-4 rounded-[var(--m-r-sm)] bg-[var(--m-gron-bg)] px-3.5 py-2.5 text-[13.5px] text-[var(--m-gron)]",
      }
    : {
        lista: "divide-y divide-[#E5E5EA]",
        rad: "flex gap-4 py-4",
        bild: "h-24 w-24 shrink-0 rounded-xl sm:h-28 sm:w-28",
        tyst: "text-[#6E6E73]",
        storlek: "rounded-md bg-[#F2F2F4] px-2 py-0.5 text-[12px]",
        marginal: "text-[#17703A]",
        korrektur: "",
        summa: "mt-2 border-t border-[#1D1D1F] pt-4",
        totalt: "text-[22px] font-bold tracking-tight",
        ruta: "mt-3 flex items-baseline justify-between gap-4 rounded-xl bg-[#DFF5E7] px-3 py-2 text-[13.5px] text-[#17703A]",
      };
  return (
    <div>
      <ul className={c.lista}>
        {quote.lines.map((l, i) => {
          const p = nwProduct(l.productId);
          if (!p) return null;
          return (
            <li key={`${l.productId}-${i}`} className={c.rad}>
              <LineMock line={l} className={c.bild} />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold">{l.name}</p>
                    <p className={`text-[12.5px] ${c.tyst}`}>
                      {colorName(l.color)} · {designSummary(p, l.design)}
                    </p>
                  </div>
                  <p className="shrink-0 text-[15px] font-semibold">{sek(l.total)}</p>
                </div>
                <p className="mt-2 flex flex-wrap gap-1.5">
                  {Object.entries(l.sizes).map(([s, n]) => (
                    <span key={s} className={c.storlek}>
                      {s === "One size" ? `${n} st` : `${s}: ${n}`}
                    </span>
                  ))}
                </p>
                <p className={`mt-2 text-[12.5px] ${c.tyst}`}>
                  {l.qty} st × {sek(l.unit)} ({sek(l.unitProduct)} produkt + {sek(l.unitPrint)} tryck){l.setup ? ` + tryckstart ${sek(l.setup)}` : ""}
                </p>
                {cost ? <p className={`mt-0.5 text-[12.5px] ${c.marginal}`}>New Waves pris {sek(l.cost)} · marginal {sek(l.total - l.cost)}</p> : null}
                {l.proofs?.length ? (
                  <div className="mt-2 flex gap-1.5">
                    {l.proofs.map((pr) =>
                      mall ? (
                        <a key={pr.image} href={pr.image} target="_blank" rel="noreferrer" title={pr.label} className={c.korrektur}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={pr.image} alt={pr.label} />
                        </a>
                      ) : (
                        <a key={pr.image} href={pr.image} target="_blank" rel="noreferrer" title={pr.label}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={pr.image} alt={pr.label} className="h-12 w-12 rounded-lg bg-[#F4F4F2] object-cover" />
                        </a>
                      ),
                    )}
                  </div>
                ) : null}
                {edit ? <LineStudio quoteId={edit.quoteId} index={i} line={l} markup={edit.markup} /> : null}
              </div>
            </li>
          );
        })}
      </ul>
      <div className={c.summa}>
        <div className="flex items-baseline justify-between gap-4">
          <p className={`text-[14px] ${c.tyst}`}>Totalt exkl. moms</p>
          <p className={c.totalt}>{sek(quote.totalSek)}</p>
        </div>
        <div className={`mt-1 flex items-baseline justify-between gap-4 text-[13px] ${c.tyst}`}>
          <p>Inkl. moms</p>
          <p>{sek(quote.totalSek * 1.25)}</p>
        </div>
        {cost ? (
          <div className={c.ruta}>
            <p>Er marginal</p>
            <p className="font-semibold">
              {sek(quote.totalSek - quote.costSek)} ({Math.round(((quote.totalSek - quote.costSek) / Math.max(1, quote.totalSek)) * 100)} %)
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Offertens händelser, den senaste överst (bara i återförsäljarens dashboard). */
export function Timeline({ events }: { events: Quote["events"] }) {
  return (
    <ol className="relative ml-1.5 border-l border-[var(--m-line)]">
      {[...events].reverse().map((e, i) => (
        <li key={`${e.at}-${i}`} className="relative pb-4 pl-5 last:pb-0">
          <span className={`absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full ${i === 0 ? "bg-[var(--m-accent)]" : "bg-[var(--m-line-2)]"}`} />
          <p className="text-[13.5px]">
            <span className="font-semibold">{e.who}</span> · {e.text}
          </p>
          <p className="text-[12px] text-[var(--m-muted)]">{fmtWhen(e.at)}</p>
        </li>
      ))}
    </ol>
  );
}
