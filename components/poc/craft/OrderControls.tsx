"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Ett val i verktygsraden (mallen): en rullista i samma form som sökfältet (`m-sok`), med pilen till höger. Etiketten
 * läses upp men syns inte; det första valet ("Alla klubbar") säger vad listan gäller.
 */
export function ValPill({ label, value, onChange, children, className = "" }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode; className?: string }) {
  return (
    <label className={`relative block min-w-0 max-w-full ${className}`}>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-[42px] w-full max-w-full appearance-none truncate rounded-full bg-[var(--m-surface)] pl-4 pr-10 text-[14px] text-[var(--m-ink)] shadow-[inset_0_0_0_1px_var(--m-line)] outline-none transition-shadow focus:shadow-[inset_0_0_0_2px_var(--m-accent)]"
      >
        {children}
      </select>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[var(--m-muted)]" aria-hidden>
        <path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  );
}

/** Ett val som byter sida: varje alternativ har sin adress. */
export function LankVal({ label, value, options, className }: { label: string; value: string; options: { value: string; label: string; href: string }[]; className?: string }) {
  const router = useRouter();
  return (
    <ValPill label={label} value={value} className={className} onChange={(v) => router.push(options.find((o) => o.value === v)?.href ?? options[0].href)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </ValPill>
  );
}

/** Klubbfiltret i Crafts ordervy: byter `?klubb=` och behåller statusfiltret och sökningen. */
export function ClubFilter({ clubs, value, status, q }: { clubs: { id: string; name: string }[]; value: string; status?: string; q?: string }) {
  const router = useRouter();
  return (
    <ValPill
      label="Klubb"
      value={value}
      className="w-full sm:w-auto sm:max-w-[240px]"
      onChange={(v) => {
        const next = new URLSearchParams({ ...(status ? { status } : {}), ...(v ? { klubb: v } : {}), ...(q ? { q } : {}) });
        router.push(`/newwave/craft/ordrar${next.size ? `?${next}` : ""}`);
      }}
    >
      <option value="">Alla klubbar</option>
      {clubs.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </ValPill>
  );
}

/** Hämtar sidan på nytt med jämna mellanrum medan den syns, så att status från producenterna dyker upp av sig själv. */
export function AutoRefresh({ seconds = 10 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
