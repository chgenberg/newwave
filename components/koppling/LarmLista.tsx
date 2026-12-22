"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Kryss } from "@/components/newwave/mall/Ruta";
import type { Larm } from "@/lib/koppling/larm";

const FRAMME = 3;
const tid = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

export function LarmLista({ larm, antal, kvittera }: { larm: Larm[]; antal: number; kvittera: boolean }) {
  const router = useRouter();
  const [borta, setBorta] = useState<string[]>([]);
  const [alla, setAlla] = useState(false);
  const [fel, setFel] = useState(false);
  const kvar = larm.filter((l) => !borta.includes(l.id));
  if (!kvar.length) return null;
  const klar = async (id: string) => {
    setBorta((b) => [...b, id]);
    const r = await fetch(`/api/v1/craft/larm/${id}`, { method: "DELETE" }).catch(() => null);
    setFel(!r?.ok);
    if (r?.ok) router.refresh();
    else setBorta((b) => b.filter((x) => x !== id));
  };
  return (
    <section className="m-kort m-lista" data-larm aria-label="Larm">
      <div className="m-list-huvud">
        <h2 className="m-rubrik2">Larm</h2>
        <span className="m-marke m-rod">{antal - borta.length}</span>
      </div>
      <ul>
        {(alla ? kvar : kvar.slice(0, FRAMME)).map((l) => (
          <li key={l.id} className="m-rad grid-cols-[minmax(0,1fr)_36px] py-3">
            <span className="min-w-0">
              {l.lank ? (
                <Link href={l.lank} className="font-semibold [overflow-wrap:anywhere] hover:underline">
                  {l.text}
                </Link>
              ) : (
                <span className="font-semibold [overflow-wrap:anywhere]">{l.text}</span>
              )}
              <span className="m-dam block text-[13px]">
                {tid(l.at)}
                {l.antal > 1 ? ` · ${l.antal} gånger` : ""}
              </span>
            </span>
            {kvittera ? (
              <button type="button" className="m-rund" aria-label="Klart" title="Klart" onClick={() => void klar(l.id)}>
                <Kryss />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {fel ? <p className="m-fel px-6 pb-4">Det gick inte. Försök igen.</p> : null}
      {!alla && kvar.length > FRAMME ? (
        <div className="border-t border-[var(--m-line)] px-6 py-4">
          <button type="button" className="m-knapp-tyst m-liten" onClick={() => setAlla(true)}>
            Visa alla
          </button>
        </div>
      ) : null}
    </section>
  );
}
