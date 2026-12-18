"use client";

import { useActionState, useState } from "react";
import type { JobStatus, Producer } from "@/lib/poc/types";
import { advanceJob, reportProblem } from "./actions";
import { CAN_REPORT, NEXT_STEP, NOTE_MAX, TRACKING_MAX } from "./steps";

/**
 * Knapparna för jobbet: nästa steg (Acceptera → Starta produktion → Markera som skickad, med spårningsnumret sist),
 * Rapportera problem med en obligatorisk beskrivning, och Ta upp igen när jobbet har ett problem. Komponenten ska ha
 * jobbets status som `key`, så att formulären börjar om när jobbet flyttas.
 */
export function JobActions({ producer, jobId, status }: { producer: Producer; jobId: string; status: JobStatus }) {
  const [state, action, pending] = useActionState(advanceJob, {});
  const [problem, report, reporting] = useActionState(reportProblem, {});
  const [open, setOpen] = useState(false);
  const step = NEXT_STEP[status];
  const ship = step?.status === "skickad";
  const canReport = CAN_REPORT.includes(status);
  const busy = pending || reporting;

  return (
    <div className="grid gap-3">
      {step ? (
        <form action={action} className="grid gap-3">
          <input type="hidden" name="producer" value={producer} />
          <input type="hidden" name="jobId" value={jobId} />
          <input type="hidden" name="status" value={step.status} />
          {ship ? (
            <div className="m-falt">
              <label htmlFor={`sparning-${jobId}`}>Spårningsnummer</label>
              <input id={`sparning-${jobId}`} name="tracking" required maxLength={TRACKING_MAX} autoComplete="off" spellCheck={false} placeholder="t.ex. 00370712345678901" className="font-[family-name:var(--m-mono)] text-[13.5px]!" />
            </div>
          ) : null}
          <button type="submit" disabled={busy} className="m-knapp m-bred">
            {pending ? "Sparar …" : step.label}
          </button>
        </form>
      ) : null}
      {state.error ? (
        <p role="alert" className="m-fel">
          {state.error}
        </p>
      ) : null}
      {canReport && !open ? (
        <button type="button" onClick={() => setOpen(true)} disabled={busy} className="m-knapp-tyst m-fara justify-self-start">
          Rapportera problem
        </button>
      ) : null}

      {canReport && open ? (
        <form action={report} className="grid gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] p-4">
          <input type="hidden" name="producer" value={producer} />
          <input type="hidden" name="jobId" value={jobId} />
          <div className="m-falt">
            <label htmlFor={`problem-${jobId}`}>Vad är fel?</label>
            <textarea id={`problem-${jobId}`} name="note" required maxLength={NOTE_MAX} rows={3} autoFocus placeholder="t.ex. Garnet i klubbens blå är slut, nytt kommer på fredag" className="bg-[var(--m-surface)]! py-3!" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy} className="m-knapp m-liten bg-[var(--m-danger)]">
              {reporting ? "Sparar …" : "Rapportera"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="m-knapp-tyst m-liten">
              Avbryt
            </button>
          </div>
          {problem.error ? (
            <p role="alert" className="m-fel">
              {problem.error}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
