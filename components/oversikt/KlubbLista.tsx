"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MAX_JAMFOR } from "@/lib/oversikt/filter";
import { Pil } from "./delar";

export type KlubbListrad = { id: string; namn: string; under: string; href: string; tal: string[]; andring: React.ReactNode };

/** Klubbarna med nyckeltal. Kryssa i upp till fem för att ställa dem bredvid varandra. */
export function KlubbLista({ rader, rubriker, jamfor }: { rader: KlubbListrad[]; rubriker: string[]; /** Adressen till jämförelsen; klubbarna läggs till i `klubb`. */ jamfor: string }) {
  const router = useRouter();
  const [valda, setValda] = useState<string[]>([]);
  const fullt = valda.length >= MAX_JAMFOR;
  const visa = () => router.push(`${jamfor}${jamfor.includes("?") ? "&" : "?"}klubb=${valda.join(",")}`);
  const KOL = "grid-cols-[20px_minmax(0,1fr)_auto_36px] md:grid-cols-[20px_minmax(0,1fr)_repeat(var(--kol),104px)_84px_36px]";
  const stil = { "--kol": rubriker.length } as React.CSSProperties;
  return (
    <>
      <section className="m-kort m-lista">
        <div className={`m-rad m-th hidden md:grid ${KOL}`} style={stil}>
          <span />
          <span>Klubb</span>
          {rubriker.map((r) => (
            <span key={r} className="text-right">
              {r}
            </span>
          ))}
          <span className="text-right">Ändring</span>
          <span />
        </div>
        <ul>
          {rader.map((r) => (
            <li key={r.id} className={`m-rad ${KOL}`} style={stil}>
              <input
                type="checkbox"
                aria-label={`Jämför ${r.namn}`}
                className="h-4 w-4 accent-[var(--m-ink)]"
                checked={valda.includes(r.id)}
                disabled={fullt && !valda.includes(r.id)}
                onChange={(e) => setValda(e.target.checked ? [...valda, r.id] : valda.filter((x) => x !== r.id))}
              />
              <Link href={r.href} className="min-w-0">
                <span className="block truncate font-semibold">{r.namn}</span>
                <span className="m-dam block truncate">{r.under}</span>
              </Link>
              {r.tal.map((t, i) => (
                <span key={rubriker[i]} className={`text-right tabular-nums ${i ? "hidden md:block" : "font-semibold"}`}>
                  {t}
                </span>
              ))}
              <span className="hidden justify-self-end md:block">{r.andring}</span>
              <Link href={r.href} className="m-rund" aria-label={r.namn}>
                <Pil />
              </Link>
            </li>
          ))}
        </ul>
      </section>
      {valda.length ? (
        <div className="sticky bottom-4 z-20 flex items-center justify-between gap-3 justify-self-center rounded-[var(--m-r-pill)] bg-[var(--m-surface)] p-2 pl-5 shadow-[inset_0_0_0_1px_var(--m-line-2),0_12px_32px_-12px_var(--m-djup)]">
          <span className="text-[14px]">
            {valda.length} av {MAX_JAMFOR} valda
          </span>
          <button type="button" className="m-knapp-tyst m-liten" onClick={() => setValda([])}>
            Rensa
          </button>
          <button type="button" className="m-knapp m-liten" disabled={valda.length < 2} onClick={visa}>
            Jämför
          </button>
        </div>
      ) : null}
    </>
  );
}
