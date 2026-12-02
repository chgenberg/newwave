"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";

/**
 * Laddningsbannern medan något arbetar: snurran, vad som görs just nu, hur långt det kommit i procent och en stapel
 * från 0 till 100 %. Som ett litet kort nere i hörnet (sidan går att använda under tiden), eller med `inline` i sidans
 * flöde, där det som väntas på ska dyka upp.
 *
 * Servern streamar inte, så stapeln följer både en typisk tid och andelen klara delar – den går aldrig bakåt, och når
 * 100 % först när allt är klart.
 */
export function AgentLoader({
  title,
  stages,
  done,
  total,
  complete,
  doneText = "Allt nedan är på riktigt och kan beställas direkt.",
  place = "bottom-[max(16px,env(safe-area-inset-bottom))] left-3 sm:left-6",
  inline = false,
  sub,
  seconds = 35,
}: {
  /** Rubriken när allt är klart. */
  title: string;
  /** Det som görs, i tur och ordning. Raden byts allt eftersom stapeln växer. */
  stages: string[];
  done: number;
  total: number;
  complete: boolean;
  /** Raden under rubriken när allt är klart. */
  doneText?: string;
  /** Var kortet sitter; sidor med mobilmeny längst ner lyfter det över menyn. Gäller inte med `inline`. */
  place?: string;
  /** I sidans flöde i stället för i hörnet: bannern fyller bredden där den står. */
  inline?: boolean;
  /** Raden under statusen medan arbetet pågår, i stället för "N av M klart · du kan bläddra under tiden". */
  sub?: string;
  /** Ungefär hur länge arbetet brukar ta, i sekunder: så fort rör sig stapeln mellan de klara delarna. */
  seconds?: number;
}) {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  // Uppskattningen gäller som den var när bannern visades: en ny uppskattning mitt i arbetet får inte stapeln att hoppa.
  const [typisk] = useState(() => Math.max(1, seconds));

  useEffect(() => {
    if (complete) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [complete]);

  const byTime = 0.92 * (1 - Math.exp(-(now - start) / 1000 / typisk));
  const progress = complete ? 1 : Math.max(byTime, total ? Math.min(1, done / total) * 0.96 : 0);
  const pct = complete ? 100 : Math.min(99, Math.round(progress * 100));
  const line = complete ? title : stages[Math.min(stages.length - 1, Math.floor(progress * stages.length))];
  const under = complete ? doneText : (sub ?? `${done} av ${total} klart · du kan bläddra under tiden`);

  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 0, y: inline ? 8 : 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: inline ? 8 : 24 }}
      transition={{ type: "spring", bounce: 0.2, duration: 0.5 }}
      className={`${inline ? "w-full" : `fixed ${place} z-40 w-[min(360px,calc(100vw-24px))]`} flex items-start gap-3 rounded-[22px] bg-[#1D1D1F] p-4 text-white shadow-[0_24px_60px_-20px_rgba(0,0,0,0.55)]`}
    >
      <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${complete ? "bg-[#34C759]" : ""}`}>
        {complete ? (
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m5 12 5 5 9-10" />
          </svg>
        ) : (
          <span className="h-6 w-6 animate-spin rounded-full border-[2.5px] border-white/25 border-t-white" aria-hidden />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-3">
          <div className="min-w-0 flex-1">
            <AnimatePresence mode="wait" initial={false}>
              <motion.p key={line} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} className="text-[14.5px] font-semibold leading-snug">
                {line}
              </motion.p>
            </AnimatePresence>
          </div>
          <span className="shrink-0 text-[14.5px] font-semibold tabular-nums leading-snug" aria-hidden>
            {pct} %
          </span>
        </div>
        {under ? <p className="mt-0.5 text-[12px] text-white/60">{under}</p> : null}
        <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-label={line} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="h-full rounded-full bg-white transition-[width] duration-300" style={{ width: `${(progress * 100).toFixed(1)}%` }} />
        </div>
      </div>
    </motion.div>
  );
}
