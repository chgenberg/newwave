"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { HUB_TARGETS, type HubTarget, targetShort } from "@/lib/newwave/hub";
import { Icon } from "./DashNav";
import { openHelp } from "./Help";
import { ShareDemo } from "./ShareDemo";
import { STORAGE_PREFIX } from "./workspace/roles";

/** Rensar besökarens egen demomiljö på servern och det studion sparat i webbläsaren. */
function Restart() {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "confirm" | "busy">("idle");

  const restart = async () => {
    setStep("busy");
    await fetch("/api/v1/newwave/demo", { method: "DELETE" }).catch(() => null);
    for (const k of Object.keys(localStorage)) if (k.startsWith(STORAGE_PREFIX) || k.startsWith("nw-shop:")) localStorage.removeItem(k);
    if (window.location.pathname === "/newwave") window.location.reload();
    else router.push("/newwave");
  };

  return (
    <div className="pt-1">
      {step === "idle" ? (
        <button type="button" onClick={() => setStep("confirm")} className="flex min-h-9 w-full items-center gap-2 rounded-[var(--m-r-sm)] px-2 text-left text-[13.5px] font-semibold text-[var(--m-muted)] transition-colors hover:bg-[var(--m-hov)] hover:text-[var(--m-ink)]">
          <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 shrink-0 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5" />
          </svg>
          Börja om demon
        </button>
      ) : (
        <div role="group" aria-label="Börja om demon" className="grid gap-2 px-2 pb-1 pt-1">
          <p className="m-dam">Allt du har skapat och ändrat försvinner.</p>
          <div className="flex gap-1.5">
            <button type="button" disabled={step === "busy"} onClick={restart} className="m-knapp m-liten flex-1">
              {step === "busy" ? "Börjar om…" : "Ja, börja om"}
            </button>
            <button type="button" disabled={step === "busy"} onClick={() => setStep("idle")} className="m-knapp-tyst m-liten">
              Avbryt
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Växlar mellan designmotorn och de fyra dashboardsen. På datorn en diskret pil längst till vänster om menyn,
 * i toppraden på mobil (`bar`), där namnet på den aktuella ytan blir knappen.
 */
export function HubSwitch({ active, bar }: { active: HubTarget; bar?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const current = HUB_TARGETS.find((t) => t.id === active);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={root} className={`relative ${bar ? "min-w-0" : "flex self-stretch"}`}>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        aria-label={bar ? `${current?.title ?? "Byt yta"} – byt till designmotorn eller en dashboard` : open ? "Dölj dashboards" : "Visa designmotorn och dashboards"}
        className={
          bar
            ? "flex min-h-9 min-w-0 max-w-full items-center gap-1 rounded-full py-1 pl-2.5 pr-2 text-[14px] font-semibold text-[var(--m-muted)] transition-colors hover:bg-[var(--m-hov)] hover:text-[var(--m-ink)]"
            : "group grid w-5 place-items-center rounded-full text-[var(--m-muted)] transition-colors hover:bg-[var(--m-hov)] hover:text-[var(--m-ink)]"
        }
      >
        {bar ? <span className="hidden truncate min-[380px]:block">{targetShort(active)}</span> : null}
        <svg viewBox="0 0 24 24" aria-hidden className={`h-4 w-4 shrink-0 fill-none stroke-current transition-transform duration-300 ${open ? "rotate-180" : bar ? "" : "group-hover:translate-x-0.5"}`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d={bar ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6"} />
        </svg>
      </button>

      <AnimatePresence>
        {open ? (
          <motion.nav
            id={id}
            aria-label="Designmotorn och dashboards"
            initial={{ opacity: 0, x: bar ? 0 : -10, y: bar ? -6 : 0, scale: 0.98 }}
            animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: bar ? 0 : -10, y: bar ? -6 : 0, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className={`absolute z-[100] grid w-[260px] gap-0.5 rounded-[var(--m-r)] bg-[var(--m-surface)] p-2 text-[var(--m-ink)] shadow-[inset_0_0_0_1px_var(--m-line),0_30px_70px_-24px_var(--m-djup)] ${bar ? "left-0 top-[calc(100%+8px)] origin-top-left" : "left-[calc(100%+6px)] top-0 origin-left"}`}
          >
            {HUB_TARGETS.map((t) => {
              const on = t.id === active;
              return (
                <Link key={t.id} href={t.href} onClick={() => setOpen(false)} aria-current={on ? "page" : undefined} className={`flex items-center gap-3 rounded-[var(--m-r-sm)] p-1.5 transition-colors ${on ? "bg-[var(--m-hov)]" : "hover:bg-[var(--m-hov)]"}`}>
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${on ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "bg-[var(--m-tint)] text-[var(--m-ink)]"}`}>
                    <Icon name={t.icon} className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 truncate text-[14px] font-semibold">{t.title}</span>
                </Link>
              );
            })}
            <div className="mt-1 grid gap-0.5 border-t border-[var(--m-line)] pt-2">
              {active !== "studio" ? (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    openHelp();
                  }}
                  className="flex min-h-9 w-full items-center gap-2 rounded-[var(--m-r-sm)] px-2 text-left text-[13.5px] font-semibold text-[var(--m-muted)] transition-colors hover:bg-[var(--m-hov)] hover:text-[var(--m-ink)]"
                >
                  <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 shrink-0 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01" />
                  </svg>
                  Visa guiden
                </button>
              ) : null}
              <div className="px-1">
                <ShareDemo variant="menu" />
              </div>
            </div>
            <Restart />
          </motion.nav>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
