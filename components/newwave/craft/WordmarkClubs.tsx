"use client";

import { useEffect, useState } from "react";
import { registryAsset } from "@/lib/newwave/clubAssets";
import type { ClubItem } from "@/lib/newwave/clubRegistry";
import type { LabClub } from "./WordmarkLab";

type Page = { total: number; items: ClubItem[] };

const API = "/api/v1/newwave/registry";

type Props = {
  selected: LabClub[];
  onToggle: (c: LabClub) => void;
  /** Med den här går det att välja alla klubbar som sökningen visar på en gång. */
  onPickAll?: (clubs: LabClub[]) => void;
  title?: string;
};

/** Klubbarna i klubbregistret som har fått ett klubbmärke, de största först eller de som matchar sökningen; listan växer medan skrapningen pågår. */
export function useRegistryClubs() {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState<Page | null>(null);
  const [limit, setLimit] = useState(48);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  useEffect(() => {
    let live = true;
    const load = async () => {
      const p = new URLSearchParams({ sort: q ? "name" : "size", limit: String(limit), valbara: "1" });
      if (q) p.set("q", q);
      const res = await fetch(`${API}?${p}`, { cache: "no-store" }).catch(() => null);
      const body = res?.ok ? ((await res.json()) as Page) : null;
      if (live && body) setPage(body);
    };
    void load();
    const t = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [q, limit]);

  return { text, setText, page, more: () => setLimit((l) => l + 48) };
}

export const num = new Intl.NumberFormat("sv-SE");

/** Alla klubbar i klubbregistret som har fått ett klubbmärke, som en rad med kort (mallen). */
export function WordmarkClubs({ selected, onToggle, onPickAll, title = "Alla klubbar" }: Props) {
  const { text, setText, page, more } = useRegistryClubs();

  return (
    <section className="m-kort m-lista">
      <div className="m-list-huvud flex-wrap">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="m-rubrik2">{title}</h2>
          <span className="m-dam">{page ? num.format(page.total) : "Hämtar…"}</span>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 min-[700px]:w-auto">
          <label className="m-sok w-full min-[700px]:w-[280px]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4 4" strokeLinecap="round" />
            </svg>
            <span className="sr-only">Sök klubb</span>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Sök klubb eller ort" />
          </label>
          {onPickAll && page?.items.length ? (
            <button type="button" onClick={() => onPickAll(page.items.map((c) => ({ id: c.id, name: c.name })))} className="m-knapp-tyst m-liten">
              Välj alla {num.format(page.items.length)} som visas
            </button>
          ) : null}
        </div>
      </div>
      <ul className="flex snap-x gap-2.5 overflow-x-auto px-6 pb-5 [scrollbar-width:thin]">
        {selected
          .filter((v) => !page?.items.some((c) => c.id === v.id))
          .map((v) => (
            <li key={v.id} className="snap-start">
              <Chip club={{ id: v.id, name: v.name }} active onClick={() => onToggle(v)} />
            </li>
          ))}
        {page?.items.map((c) => (
          <li key={c.id} className="snap-start">
            <Chip club={c} active={selected.some((v) => v.id === c.id)} onClick={() => onToggle({ id: c.id, name: c.name })} />
          </li>
        ))}
        {page && page.items.length < page.total ? (
          <li className="snap-start">
            <button type="button" onClick={more} className="m-knapp-tyst h-[112px] w-[112px] rounded-[var(--m-r-sm)] px-0 text-[13px]">
              Visa fler
            </button>
          </li>
        ) : null}
        {page && page.total === 0 ? <li className="m-dam py-6">Ingen klubb med klubbmärke matchar sökningen än.</li> : null}
      </ul>
    </section>
  );
}

export function ClubLogo({ club, className }: { club: Pick<ClubItem, "id"> & Partial<Pick<ClubItem, "at" | "onDark" | "logo">>; className: string }) {
  return (
    <span className={`flex items-center justify-center ${className}`} style={{ background: club.onDark ? "#1C1C1E" : "#F4F3F0" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- skrapat klubbmärke */}
      <img src={club.logo ?? registryAsset(club.id, club.at, "logo.png")} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
    </span>
  );
}

function Chip({ club, active, onClick }: { club: Pick<ClubItem, "id" | "name"> & Partial<Pick<ClubItem, "at" | "onDark" | "colors" | "logo">>; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={`block w-[112px] rounded-[var(--m-r-sm)] p-1 text-left transition-colors ${active ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "hover:bg-[var(--m-hov)]"}`}>
      <ClubLogo club={club} className="h-[84px] rounded-[9px] p-2.5" />
      <span className="mt-1.5 block truncate px-1 text-[12px] font-semibold leading-tight">{club.name}</span>
    </button>
  );
}
