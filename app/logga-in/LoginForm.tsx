"use client";

import { useActionState, useState } from "react";
import { knapp, oga, rubrik } from "@/components/konto/KontoKort";
import type { Role } from "@/lib/poc/types";
import { loginAction } from "./actions";

/** Formuläret: rollen (förvald ur adressen), lösenordet och sidan att komma tillbaka till. */
export function LoginForm({ roles, initial, next }: { roles: { id: Role; name: string; label: string }[]; initial: Role; next: string }) {
  const [state, action, pending] = useActionState(loginAction, null);
  const [role, setRole] = useState<Role>(initial);
  const current = roles.find((r) => r.id === role) ?? roles[0];
  return (
    <form action={action} className="grid gap-3.5">
      <p className={oga}>Logga in</p>
      <h1 className={rubrik}>{current.label}</h1>
      <input type="hidden" name="next" value={next} />
      <fieldset className="m-falt mt-1.5 min-w-0 border-0 p-0">
        <legend className="m-falt-namn mb-2 p-0">Roll</legend>
        <div className="m-filter grid w-full auto-cols-fr grid-flow-col">
          {roles.map((r) => (
            <label
              key={r.id}
              className={`flex h-[34px] cursor-pointer items-center justify-center rounded-full text-[13.5px] font-semibold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--m-ink)] ${r.id === role ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "text-[var(--m-muted)] hover:text-[var(--m-ink)]"}`}
            >
              <input type="radio" name="roll" value={r.id} checked={r.id === role} onChange={() => setRole(r.id)} className="sr-only" />
              {r.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="m-falt">
        <label htmlFor="poc-password">Lösenord</label>
        <input
          id="poc-password"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          aria-invalid={Boolean(state?.error)}
          aria-describedby={state?.error ? "poc-password-error" : undefined}
          className={state?.error ? "shadow-[inset_0_0_0_2px_var(--m-danger)]!" : undefined}
        />
      </div>
      {state?.error ? (
        <p id="poc-password-error" role="alert" className="m-fel">
          {state.error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={knapp}>
        {pending ? "Kontrollerar…" : "Logga in"}
      </button>
    </form>
  );
}
