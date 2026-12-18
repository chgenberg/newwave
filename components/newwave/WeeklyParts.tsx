import type { ApprovalStatus, WeeklyRun } from "@/lib/newwave/store";

const STEPS = [
  { when: "Söndag", title: "Fyra motiv" },
  { when: "Söndag", title: "Två granskare" },
  { when: "Söndag natt", title: "Komplett paket" },
  { when: "Måndag 07.00", title: "Mejl till kansliet" },
  { when: "Ni väljer", title: "Godkänn eller neka" },
];

/** Veckoflödet; `done` är hur många steg som är klara för veckans paket. */
export function WeekFlow({ status }: { status: ApprovalStatus | null }) {
  const done = status === "godkänd" ? 5 : status ? 4 : 0;
  return (
    <ol className="grid gap-3 sm:grid-cols-5">
      {STEPS.map((s, i) => {
        const state = i < done ? "done" : i === done ? "now" : "next";
        return (
          <li key={s.title} aria-current={state === "now" ? "step" : undefined} className="flex min-w-0 items-center gap-3 sm:block">
            <span aria-hidden className={`block h-[3px] w-6 shrink-0 rounded-full sm:w-full ${state === "next" ? "bg-[var(--m-line-2)]" : "bg-[var(--m-accent)]"}`} />
            <div className="min-w-0 sm:mt-3">
              <div className="m-oga-utan truncate">{s.when}</div>
              <p className={`mt-1 flex items-center gap-2 text-[14px] font-semibold leading-tight ${state === "next" ? "text-[var(--m-muted)]" : ""}`}>
                <span className="min-w-0 truncate">{s.title}</span>
                {state === "done" ? <span aria-label="klart">✓</span> : state === "now" ? <span className="m-prick" aria-label="nu" /> : null}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Motiven agenten valde mellan, med båda granskarnas betyg. */
export function WeeklyPick({ run }: { run: WeeklyRun }) {
  const win = run.candidates[run.picked];
  return (
    <details className="m-kort group">
      <summary className="flex cursor-pointer list-none items-center gap-4 px-6 py-5 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 flex-1">
          <p className="m-rubrik2">Så valdes motivet</p>
          <div className="m-dam mt-1 truncate">
            Bäst av {run.candidates.length} · Varumärke {win.brand}/10 · Sälj {win.sales}/10
          </div>
        </div>
        <span aria-hidden className="m-rund transition-transform duration-300 group-open:rotate-180">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </summary>
      <ul className="grid gap-[10px] border-t border-[var(--m-line)] p-4 sm:grid-cols-2 sm:p-5">
        {run.candidates.map((c, i) => {
          const picked = i === run.picked;
          return (
            <li key={`${c.concept.slogan}-${i}`} className={`min-w-0 rounded-[var(--m-r-sm)] p-4 ${picked ? "shadow-[inset_0_0_0_2px_var(--m-accent)]" : "bg-[var(--m-falt)] shadow-[inset_0_0_0_1px_var(--m-line)]"}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 text-[17px] font-extrabold leading-tight tracking-[-0.03em] [overflow-wrap:anywhere]">{c.concept.slogan}</p>
                {picked ? <span className="m-marke m-gron shrink-0">Valt</span> : null}
              </div>
              <div className="m-oga-utan mt-1.5 truncate">{c.concept.signal}</div>
              <p className="mt-3 flex gap-3 text-[13px] font-semibold">
                <span>Varumärke {c.brand}/10</span>
                <span>Sälj {c.sales}/10</span>
              </p>
              <p className="m-dam mt-1">{c.note}</p>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
