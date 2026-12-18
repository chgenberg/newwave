"use client";

import Link from "next/link";
import { useState } from "react";
import type { CampaignResult } from "@/lib/newwave/craft";
import { Chevron } from "./Fold";
import { STATUS_MARKE } from "./mall";
import { Crest, fmtDate, fmtN } from "./parts";

type MiniClub = { id: string; name: string; colors: [string, string]; logo?: string };

const MARKE = {
  ...STATUS_MARKE,
  schemalagd: { label: "Schemalagd", cls: "m-marke m-bla" },
  granskas: { label: "Hos Craft", cls: "m-marke bg-[var(--m-ink)] text-[var(--m-on-ink)]" },
};

/** Kampanjerna som rader i ett kort (mallen); en rad fälls ut med klubbarnas svar. */
export function CampaignResults({ campaigns, clubs }: { campaigns: CampaignResult[]; clubs: MiniClub[] }) {
  const [open, setOpen] = useState<string | null>(campaigns.find((c) => !c.scheduled)?.id ?? null);
  const byId = Object.fromEntries(clubs.map((c) => [c.id, c]));

  if (!campaigns.length) return <p className="m-tomt">Inga kampanjer än.</p>;
  return (
    <ul>
      {campaigns.map((c) => {
        const n = c.clubs.length;
        const isOpen = open === c.id;
        const steps = [
          { label: "Skickad", v: c.scheduled ? 0 : n },
          { label: "Godkänd", v: c.approved },
          { label: "Säljer", v: c.clubs.filter((x) => x.sold > 0).length },
        ];
        return (
          <li key={c.id}>
            <button type="button" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] gap-y-3 py-3.5 md:grid-cols-[minmax(0,1fr)_minmax(0,240px)_90px_36px]">
              <span className="col-start-1 row-start-1 min-w-0">
                <span className="flex items-center gap-2">
                  <span className="truncate font-semibold">{c.title}</span>
                  {c.scheduled ? <span className={`${MARKE.schemalagd.cls} shrink-0`}>Schemalagd</span> : null}
                </span>
                <span className="m-dam block truncate">
                  {c.occasion} · {c.scheduled ? `skickas ${fmtDate(c.sendAt!)}` : fmtDate(c.sendAt ?? c.createdAt)} · {n} klubbar
                  {c.deadline ? ` · godkänn senast ${fmtDate(c.deadline)}` : ""}
                </span>
              </span>
              <span className="col-span-2 row-start-2 grid grid-cols-3 gap-2 md:col-span-1 md:col-start-2 md:row-start-1" aria-label="Tratt">
                {steps.map((s) => (
                  <span key={s.label} className="min-w-0">
                    <span className="block h-1.5 rounded-full bg-[var(--m-tint)]">
                      <span className="block h-full rounded-full bg-[var(--m-ink)]" style={{ width: `${n ? (s.v / n) * 100 : 0}%` }} />
                    </span>
                    <span className="m-dam mt-1 block truncate text-[12px]">
                      {s.label} <span className="font-semibold tabular-nums text-[var(--m-ink)]">{s.v}</span>
                    </span>
                  </span>
                ))}
              </span>
              <span className="col-span-2 row-start-3 text-[13px] md:col-span-1 md:col-start-3 md:row-start-1 md:text-right">
                <span className="text-[17px] font-bold tabular-nums">{fmtN(c.sold)}</span>
                <span className="text-[var(--m-muted)]"> sålda</span>
              </span>
              <span className="m-rund col-start-2 row-start-1 md:col-start-4" aria-hidden>
                <Chevron open={isOpen} />
              </span>
            </button>
            {isOpen ? (
              <div className="m-upp border-t border-[var(--m-line)] px-4 py-5 sm:px-6">
                <p className="m-dam max-w-[760px]">{c.brief}</p>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {c.clubs.map((x) => {
                    const club = byId[x.clubId];
                    return (
                      <li key={x.clubId} className="flex min-h-[48px] items-center gap-2.5 rounded-[var(--m-r-sm)] bg-[var(--m-surface)] px-3 py-2 text-[13.5px] shadow-[inset_0_0_0_1px_var(--m-line)]">
                        {club ? <Crest name={club.name} logo={club.logo} colors={club.colors} size={22} /> : null}
                        <span className="min-w-0 flex-1 truncate font-semibold">{club?.name ?? x.clubId}</span>
                        {x.sold ? <span className="m-dam tabular-nums">{x.sold} st</span> : null}
                        <span className={`${MARKE[x.status].cls} shrink-0`}>{MARKE[x.status].label}</span>
                      </li>
                    );
                  })}
                </ul>
                {!c.scheduled && clubs.length > n ? (
                  <Link href={`/newwave/craft/skapa?kampanj=${c.id}`} className="m-knapp m-liten mt-4">
                    Skicka till de {clubs.length - n} andra klubbarna
                  </Link>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
