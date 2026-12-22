"use client";

import { useEffect, useState } from "react";
import type { LabClub } from "./WordmarkLab";
import { Konceptlank } from "@/components/koppling/Shoplank";

type Issue = { id: string; level: "fel" | "varning" | "info"; text: string; fix: string };
type Item = { id: string; name: string; logo?: string; issues: Issue[] };
type Queue = { checked: number; approved: number; flagged: number; counts: Record<string, number>; items: Item[]; labels: Record<string, string> };

const PAGE = 20;
const tone = (l: Issue["level"]) => (l === "fel" ? "m-marke m-rod" : l === "varning" ? "m-marke m-orange" : "m-marke m-gra");

/**
 * Granskningskön: klubbar vars wordmarks inte bör gå ut som de är – vitt märke, fel eller saknade färger, konstig
 * namndelning, lågupplöst märke. Största föreningarna först; klubbar som själva godkänt är redan borta ur kön.
 */
export function WordmarkQueue({ onFocus }: { onFocus: (c: LabClub) => void }) {
  const [issue, setIssue] = useState("");
  const [data, setData] = useState<Queue | null>(null);
  const [more, setMore] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/v1/newwave/wordmark/quality?limit=${PAGE}${issue ? `&issue=${issue}` : ""}`)
      .then((r) => (r.ok ? (r.json() as Promise<Queue>) : null))
      .then((d) => {
        if (!live) return;
        setData(d);
        setMore([]);
      });
    return () => {
      live = false;
    };
  }, [issue]);

  const loadMore = async () => {
    if (!data) return;
    setBusy(true);
    const r = await fetch(`/api/v1/newwave/wordmark/quality?limit=${PAGE}&offset=${data.items.length + more.length}${issue ? `&issue=${issue}` : ""}`);
    const d = r.ok ? ((await r.json()) as Queue) : null;
    if (d) setMore((m) => [...m, ...d.items]);
    setBusy(false);
  };

  if (!data) return <p className="m-dam">Kontrollerar klubbarna…</p>;
  const items = [...data.items, ...more];
  const chips = Object.entries(data.counts).sort((a, b) => b[1] - a[1]);

  return (
    <div className="flex flex-col gap-4">
      <p className="m-dam">
        {data.checked} klubbar kontrollerade · <span className="font-semibold text-[var(--m-ink)]">{data.flagged} behöver granskas</span> · {data.approved} godkända av klubben själv
      </p>
      <div className="m-filter self-start" role="group" aria-label="Filtrera på kontroll">
        <button type="button" aria-pressed={!issue} onClick={() => setIssue("")}>
          Alla
        </button>
        {chips.map(([id, n]) => (
          <button key={id} type="button" aria-pressed={issue === id} onClick={() => setIssue(id)}>
            {data.labels[id] ?? id} <small>{n}</small>
          </button>
        ))}
      </div>
      <ul>
        {items.map((c) => {
          const shown = c.issues.filter((i) => i.level !== "info");
          return (
            <li key={c.id} className="m-rad grid-cols-[44px_minmax(0,1fr)] px-0 py-3 min-[760px]:grid-cols-[44px_minmax(0,1fr)_auto]">
              <span className="m-bild grid-rows-1 h-11 w-11 p-1 shadow-[inset_0_0_0_1px_var(--m-line)]">
                {/* eslint-disable-next-line @next/next/no-img-element -- klubbens märke */}
                {c.logo ? <img src={c.logo} alt="" loading="lazy" className="absolute inset-1 h-[calc(100%-8px)] w-[calc(100%-8px)] object-contain" /> : null}
              </span>
              <div className="min-w-0">
                <p className="truncate font-semibold">{c.name}</p>
                <p className="m-dam truncate">{shown[0]?.text}</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {shown.map((i) => (
                    <span key={i.id} title={i.fix} className={tone(i.level)}>
                      {data.labels[i.id] ?? i.id}
                    </span>
                  ))}
                </div>
              </div>
              <div className="col-span-2 flex flex-wrap gap-2 min-[760px]:col-span-1">
                <button type="button" onClick={() => onFocus({ id: c.id, name: c.name })} className="m-knapp-tyst m-liten">
                  Visa wordmarks
                </button>
                <Konceptlank href={`/newwave/klubbar/${c.id}#godkann`} className="m-knapp-tyst m-liten">
                  Be klubben rätta ↗
                </Konceptlank>
              </div>
            </li>
          );
        })}
      </ul>
      {items.length < data.flagged ? (
        <button type="button" disabled={busy} onClick={() => void loadMore()} className="m-knapp-tyst m-liten self-start">
          {busy ? "Hämtar…" : `Visa fler (${data.flagged - items.length} kvar)`}
        </button>
      ) : null}
    </div>
  );
}
