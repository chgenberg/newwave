"use client";

import { useActionState, useState } from "react";
import { type HubActionState, resendToHubAction } from "@/app/newwave/craft/ordrar/actions";
import { cancelOrderAction, type OrderActionState } from "./actions";

/**
 * Crafts åtgärder på en order, i kortet Nästa steg (mallen): skicka den till affärssystemet igen (genom utkorgen mot
 * New Waves hubb) när det inte bekräftat ordern, och avbryta ordern med en orsak så länge inget jobb börjat tillverkas.
 * Knapparna visas bara när åtgärden är tillåten.
 */
export function OrderActions({ orderId, canCancel, canRetry }: { orderId: string; canCancel: boolean; canRetry: boolean }) {
  const [asking, setAsking] = useState(false);
  const [retry, retryAction, retrying] = useActionState<HubActionState, FormData>(resendToHubAction, {});
  const [cancel, cancelAction, cancelling] = useActionState<OrderActionState, FormData>(cancelOrderAction, {});
  const message = [cancel, retry].find((s) => s.error || s.done);
  if (!canCancel && !canRetry && !message) return null;
  return (
    <section className="m-kort grid gap-3 p-6">
      <p className="m-oga-utan">Nästa steg</p>
      {canRetry ? (
        <form action={retryAction}>
          <input type="hidden" name="orderId" value={orderId} />
          <button type="submit" disabled={retrying} className="m-knapp m-bred">
            {retrying ? "Skickar…" : "Skicka till affärssystemet igen"}
          </button>
        </form>
      ) : null}
      {canCancel && !asking ? (
        <button type="button" onClick={() => setAsking(true)} className="m-knapp-tyst m-bred m-fara">
          Avbryt order
        </button>
      ) : null}
      {canCancel && asking ? (
        <form action={cancelAction} className="grid gap-3 border-t border-[var(--m-line)] pt-4">
          <input type="hidden" name="orderId" value={orderId} />
          <div className="m-falt">
            <label htmlFor="cancel-reason">Varför avbryts ordern?</label>
            <input id="cancel-reason" name="reason" required maxLength={300} autoFocus placeholder="T.ex. kunden ångrade köpet" />
          </div>
          <p className="m-dam">Jobben stoppas, affärssystemet får en avbokning och kunden ser att ordern är avbruten.</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <button type="submit" disabled={cancelling} className="m-knapp bg-[var(--m-danger)]">
              {cancelling ? "Avbryter…" : "Avbryt ordern"}
            </button>
            <button type="button" onClick={() => setAsking(false)} className="m-knapp-tyst">
              Behåll ordern
            </button>
          </div>
        </form>
      ) : null}
      {message ? (
        <p role="status" className={message.error ? "m-fel" : "text-[13.5px] font-semibold text-[var(--m-gron)]"}>
          {message.error ?? message.done}
        </p>
      ) : null}
    </section>
  );
}
