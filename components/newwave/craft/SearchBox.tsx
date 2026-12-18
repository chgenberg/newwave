"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const Lupp = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4 4" strokeLinecap="round" />
  </svg>
);

/**
 * Sökfältet. `mall`: mallens sökfält (`m-sok`), som fyller raden det står på. Utan `mall` ser det ut som förut, för
 * sidorna som inte gjorts om (components/poc/craft).
 */
export function SearchBox({ value, onChange, placeholder, size = "lg", mall = false }: { value: string; onChange: (v: string) => void; placeholder: string; size?: "lg" | "md"; mall?: boolean }) {
  if (mall)
    return (
      <label className="m-sok w-auto min-w-0 flex-1">
        <Lupp />
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label="Sök" className="text-[16px] sm:text-[14px]" />
        {value ? (
          <button type="button" onClick={() => onChange("")} aria-label="Rensa sökningen" className="m-rund m-kryss -mr-2 h-7 w-7">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        ) : null}
      </label>
    );
  return (
    <div className="relative min-w-0 flex-1">
      <Lupp className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nw-faint)]" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label="Sök"
        className={`${size === "lg" ? "h-11" : "h-10"} w-full rounded-full bg-[var(--nw-soft)] pl-10 pr-10 text-[16px] outline-none placeholder:text-[var(--nw-faint)] focus:ring-2 focus:ring-[var(--club)] sm:text-[14px]`}
      />
      {value ? (
        <button type="button" onClick={() => onChange("")} aria-label="Rensa sökningen" className="absolute right-3 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-[15px] text-[var(--nw-muted)] hover:bg-white">
          ×
        </button>
      ) : null}
    </div>
  );
}

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => (listeners.add(fn), () => listeners.delete(fn));

/** Vyer är sparade sökningar, i webbläsaren. */
export function useSavedViews(key: string, builtIn: string[]) {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key) ?? "[]", () => "[]");
  const saved = JSON.parse(raw) as string[];
  const write = (next: string[]) => {
    localStorage.setItem(key, JSON.stringify(next));
    listeners.forEach((fn) => fn());
  };
  return {
    all: [...builtIn, ...saved.filter((v) => !builtIn.includes(v))],
    saved,
    add: (v: string) => write([...new Set([...saved, v])].slice(-8)),
    remove: (v: string) => write(saved.filter((x) => x !== v)),
  };
}

export function Toast({ message, onClose }: { message: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onClose, 2600);
    return () => clearTimeout(t);
  }, [message, onClose]);
  if (!message) return null;
  return createPortal(
    <div role="status" className="m-besked">
      ✓ {message}
    </div>,
    document.body,
  );
}
