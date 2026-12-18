"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AgentAction, Suggestion } from "@/lib/newwave/craftAgent";
import { Icon } from "../DashNav";
import { Chevron } from "./Fold";

const TONE = {
  warn: "bg-[var(--m-orange)]",
  tip: "bg-[var(--m-bla)]",
  good: "bg-[var(--m-gron)]",
} as const;

const DONE: Record<Exclude<AgentAction["kind"], "href">, string> = {
  remind: "Påminnelse skickad",
  onboard: "Uppstartslänk skickad",
  autopilot: "Autopilot påslagen",
};

export async function runAction(action: AgentAction) {
  const body = action.kind === "autopilot" ? { action: "autopilot", clubIds: action.clubIds, on: true } : { action: action.kind, clubIds: action.clubIds };
  const res = await fetch("/api/v1/newwave/craft/actions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Något gick fel");
}

export function AgentStrip({
  suggestions,
  summary,
  calm = "Inget som behöver göras just nu.",
  children,
  collapsible,
}: {
  suggestions: Suggestion[];
  summary?: string;
  calm?: string;
  children?: React.ReactNode;
  /** Startar som en rad och fälls ut på klick. */
  collapsible?: boolean;
}) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const [done, setDone] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState(!collapsible);
  const shown = suggestions.filter((s) => !hidden.includes(s.key));
  const empty = !summary && !shown.length && !children;
  const folded = collapsible && !open && !empty;
  const lead = shown.find((s) => s.tone === "warn") ?? shown[0];

  async function act(s: Suggestion) {
    if (!s.action || s.action.kind === "href") return;
    setBusy(s.key);
    try {
      await runAction(s.action);
      setDone((d) => ({
        ...d,
        [s.key]: DONE[s.action!.kind as keyof typeof DONE],
      }));
      setTimeout(() => router.refresh(), 900);
    } catch (e) {
      setDone((d) => ({
        ...d,
        [s.key]: e instanceof Error ? e.message : "Något gick fel",
      }));
    } finally {
      setBusy(null);
    }
  }

  function dismiss(key: string) {
    setHidden((h) => [...h, key]);
    void fetch("/api/v1/newwave/craft/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "dismiss", key }),
    });
  }

  const huvud = (
    <>
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--m-ink)] text-[var(--m-on-ink)]">
        <Icon name="spark" className="h-[15px] w-[15px]" />
      </span>
      <span className="m-rubrik2 shrink-0">Craft-agenten</span>
      {shown.length ? <span className="m-antal shrink-0">{shown.length}</span> : null}
    </>
  );

  return (
    <section aria-label="Craft-agentens förslag" className="m-kort m-lista">
      {collapsible && !empty ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="m-list-huvud m-rad-klick w-full min-w-0 justify-start text-left [padding-bottom:22px]">
          {huvud}
          {folded && lead ? (
            <span className="m-dam hidden min-w-0 flex-1 items-center gap-2 sm:flex">
              <span className={`h-2 w-2 shrink-0 rounded-full ${TONE[lead.tone]}`} aria-hidden />
              <span className="truncate">{lead.title}</span>
            </span>
          ) : (
            <span className="flex-1" />
          )}
          <span className="m-rund" aria-hidden>
            <Chevron open={open} />
          </span>
        </button>
      ) : (
        <div className="m-list-huvud justify-start">
          {huvud}
          {empty ? <span className="m-dam min-w-0 truncate">{calm}</span> : null}
        </div>
      )}
      {folded ? null : (
        <>
          {summary ? <p className="max-w-[760px] px-6 pb-5 text-[15px] leading-relaxed">{summary}</p> : null}
          {children ? <div className="px-6 pb-5">{children}</div> : null}
          {shown.length ? (
            <ul>
              {shown.map((s, i) => (
                <li key={s.key} className={`m-rad m-upp grid-cols-[minmax(0,1fr)] gap-y-2.5 py-3.5 sm:grid-cols-[minmax(0,1fr)_auto] ${i > 0 && !more ? "hidden sm:grid" : ""}`} style={{ "--i": i } as React.CSSProperties}>
                  <div className="min-w-0">
                    <p className="flex items-start gap-2.5 font-semibold leading-snug">
                      <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${TONE[s.tone]}`} aria-hidden />
                      {s.title}
                    </p>
                    <p className="m-dam mt-0.5 pl-[18px]">{s.detail}</p>
                  </div>
                  <div className="flex items-center gap-4 pl-[18px] sm:pl-0">
                    {done[s.key] ? (
                      <span className="m-marke m-gron">✓ {done[s.key]}</span>
                    ) : s.action?.kind === "href" ? (
                      <Link href={s.action.href!} className="m-knapp m-liten">
                        {s.action.label}
                      </Link>
                    ) : s.action ? (
                      <button type="button" disabled={busy === s.key} onClick={() => act(s)} className="m-knapp m-liten">
                        {busy === s.key ? "Skickar…" : s.action.label}
                      </button>
                    ) : null}
                    {!done[s.key] ? (
                      <button type="button" onClick={() => dismiss(s.key)} className="m-lank text-[var(--m-muted)]">
                        Inte nu
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          {shown.length > 1 && !more ? (
            <button type="button" onClick={() => setMore(true)} className="m-lank w-full border-t border-[var(--m-line)] px-6 py-4 text-left sm:hidden">
              Visa {shown.length - 1} förslag till
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
