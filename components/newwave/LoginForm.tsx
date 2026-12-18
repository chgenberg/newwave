"use client";

import { useActionState, useState } from "react";
import { login } from "@/app/newwave/las/actions";

export function LoginForm({ next, scope }: { next: string; scope?: "admin" }) {
  const [state, action, pending] = useActionState(login, null);
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="mt-1.5 grid gap-3.5">
      <input type="hidden" name="till" value={next} />
      {scope ? <input type="hidden" name="scope" value={scope} /> : null}
      <div className="m-falt">
        <label htmlFor="nw-password">Lösenord</label>
        <div className="relative">
          <input
            id="nw-password"
            name="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            autoFocus
            required
            aria-invalid={Boolean(state?.error)}
            aria-describedby={state?.error ? "nw-password-error" : undefined}
            className={`pr-[72px]! ${state?.error ? "shadow-[inset_0_0_0_2px_var(--m-danger)]!" : ""}`}
          />
          <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} className="m-knapp-tyst m-liten absolute right-1 top-1/2 min-h-9! -translate-y-1/2 px-3! shadow-none!">
            {show ? "Dölj" : "Visa"}
          </button>
        </div>
      </div>
      {state?.error ? (
        <p id="nw-password-error" role="alert" className="m-fel">
          {state.error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className="m-knapp m-bred">
        {pending ? "Kontrollerar…" : "Fortsätt"}
        {pending ? null : (
          <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        )}
      </button>
    </form>
  );
}
