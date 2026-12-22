"use client";

import { useRef, useState } from "react";
import { FONT_ROLE_LABEL, FONT_ROLES, type FontRole } from "@/lib/newwave/wordmark/fonts";
import { type Described, isTextRole, PART_HUES, READ_ROLE_LABEL, type Reading, type TextRole } from "@/lib/newwave/wordmark/importSvg";
import { levandeText, PEKA_ROLLER, type PekaRoll, peka, skriv, stilFor, textFor, valjStil } from "@/lib/newwave/wordmark/pekaUt";
import { Farger, panelHead, partRect, select } from "./ImportDelar";

const farg = (roll: PekaRoll) => PART_HUES[PEKA_ROLLER.indexOf(roll) % PART_HUES.length];
/** Så långt (i procent av bilden) får pekaren röra sig innan det är en ruta och inte ett klick. */
const DRAG_FRAN = 1.5;

/** Textrutan sparar när man lämnar den eller trycker Enter: typsnitten mäts om varje gång texten ändras. */
function TextRuta({ text, label, onSave }: { text: string; label: string; onSave: (t: string) => void }) {
  return (
    <input
      defaultValue={text}
      maxLength={60}
      aria-label={label}
      placeholder="Skriv det som står"
      onBlur={(e) => e.target.value.trim() !== text && onSave(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className={`${select} h-9 w-full min-w-0 flex-1 text-[14px]`}
    />
  );
}

/**
 * Designen utan AI: välj vad som ska pekas ut, klicka på det i bilden – eller dra en ruta runt det – och skriv det som
 * står. Ett klick till ångrar. Allt som inte pekas ut är dekor och följer med oförändrat.
 */
export function PekaUt({ file, described, reading, onChange, knappar }: { file: string; described: Described; reading: Reading; onChange: (r: Reading) => void; knappar?: React.ReactNode }) {
  const [roll, setRoll] = useState<PekaRoll>("name");
  const [aspect, setAspect] = useState<number | null>(null);
  const [ruta, setRuta] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const yta = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const drog = useRef(false);
  const { candidates } = described;
  // De små delarna ligger överst, så att de går att nå när en stor del (en bakgrund) täcker allt.
  const delar = [...candidates].sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]);

  const plats = (e: React.PointerEvent) => {
    const r = yta.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  };
  const slapp = () => {
    start.current = null;
    if (!ruta || !aspect) return setRuta(null);
    const inne = candidates.filter((c) => {
      // Delen ska ligga i rutan till större delen: en bakgrund som täcker allt följer inte med.
      const p = partRect(c, aspect);
      const bredd = Math.min(p.x + p.w, ruta.x + ruta.w) - Math.max(p.x, ruta.x);
      const hojd = Math.min(p.y + p.h, ruta.y + ruta.h) - Math.max(p.y, ruta.y);
      return bredd > 0.6 * p.w && hojd > 0.6 * p.h;
    });
    setRuta(null);
    // En ruta lägger till; det som redan har rollen ångras bara med ett klick.
    const nya = inne.filter((c) => reading.roles[c.i] !== roll).map((c) => c.i);
    onChange(peka(reading, nya, roll));
  };

  return (
    <section className="m-kort m-lista m-upp" data-peka-ut>
      <div className="m-list-huvud flex-wrap">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <h3 className="m-rubrik2">Peka ut namnet</h3>
          {knappar ? <span className="m-dam min-w-0 truncate">{file}</span> : null}
        </div>
        {knappar}
      </div>
      <div className="grid border-t border-[var(--m-line)] min-[860px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="bg-[var(--m-bg)]">
          <div
            ref={yta}
            className="relative w-full cursor-crosshair select-none bg-[#8E8E8E]"
            onPointerDown={(e) => {
              drog.current = false;
              // Med fingret rullar man sidan; där räcker klicken.
              if (e.pointerType !== "touch" && e.button === 0) start.current = plats(e);
            }}
            onPointerMove={(e) => {
              const s = start.current;
              if (!s) return;
              const p = plats(e);
              if (!drog.current && Math.hypot(p.x - s.x, p.y - s.y) < DRAG_FRAN) return;
              drog.current = true;
              setRuta({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
            }}
            onPointerUp={slapp}
            onPointerLeave={slapp}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- bilden av designen, ritad i webbläsaren */}
            <img src={described.image} alt="Designen" draggable={false} onLoad={(e) => setAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} className="block w-full" />
            {aspect
              ? delar.map((c) => {
                  const r = partRect(c, aspect);
                  const har = PEKA_ROLLER.find((p) => p === reading.roles[c.i]);
                  return (
                    <button
                      key={c.i}
                      type="button"
                      aria-pressed={har === roll}
                      aria-label={`${c.text ? `”${c.text}”` : `Del ${c.i + 1}`}: ${har ? READ_ROLE_LABEL[har] : "Dekor"}`}
                      data-del={c.i}
                      onClick={() => {
                        if (drog.current) return void (drog.current = false);
                        onChange(peka(reading, [c.i], roll));
                      }}
                      className={`absolute cursor-crosshair rounded-[3px] transition-shadow ${har ? "shadow-[0_0_0_2px_#fff,0_0_0_4.5px_var(--del)]" : "hover:shadow-[0_0_0_2px_#fff,0_0_0_4.5px_var(--del)] focus-visible:shadow-[0_0_0_2px_#fff,0_0_0_4.5px_var(--del)]"}`}
                      style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%`, "--del": farg(har ?? roll) } as React.CSSProperties}
                    />
                  );
                })
              : null}
            {ruta ? <span aria-hidden className="pointer-events-none absolute rounded-[3px] border-2 border-dashed border-white bg-white/20" style={{ left: `${ruta.x}%`, top: `${ruta.y}%`, width: `${ruta.w}%`, height: `${ruta.h}%` }} /> : null}
          </div>
        </div>
        <div className="flex min-w-0 flex-col border-t border-[var(--m-line)] min-[860px]:border-l min-[860px]:border-t-0">
          <h4 className={panelHead}>Vad är det?</h4>
          <ul className="flex flex-col gap-0.5 p-2">
            {PEKA_ROLLER.map((r) => {
              const mina = candidates.filter((c) => reading.roles[c.i] === r);
              const levande = levandeText(candidates, reading, r);
              return (
                <li key={r} className={`rounded-[8px] ${roll === r ? "bg-[var(--m-hov)]" : ""}`}>
                  <button type="button" aria-pressed={roll === r} onClick={() => setRoll(r)} className="flex min-h-10 w-full items-center gap-2.5 px-2 text-left text-[14px]">
                    <span aria-hidden className={`h-3.5 w-3.5 shrink-0 rounded-full ${roll === r ? "shadow-[0_0_0_2px_var(--m-surface),0_0_0_4px_var(--m-ink)]" : ""}`} style={{ background: farg(r) }} />
                    <span className={`min-w-0 flex-1 truncate ${roll === r || mina.length ? "font-semibold" : ""}`}>{READ_ROLE_LABEL[r]}</span>
                    {mina.length ? <span className="m-antal">{mina.length}</span> : null}
                  </button>
                  {mina.length && isTextRole(r) ? (
                    <div className="flex items-center gap-2 px-2 pb-2.5 pl-8">
                      {levande ? (
                        <span className="min-w-0 flex-1 truncate text-[14px]">”{textFor(candidates, reading, r)}”</span>
                      ) : (
                        <>
                          <TextRuta key={`${r}-${textFor(candidates, reading, r)}`} text={textFor(candidates, reading, r)} label={`Texten i ${READ_ROLE_LABEL[r]}`} onSave={(t) => onChange(skriv(candidates, reading, r as TextRole, t))} />
                          <select
                            value={stilFor(candidates, reading, r)}
                            onChange={(e) => onChange(valjStil(candidates, reading, r as TextRole, e.target.value as FontRole | "auto"))}
                            aria-label={`Typsnittets stil för ${READ_ROLE_LABEL[r]}`}
                            className={`${select} m-pil h-9 w-[124px] shrink-0`}
                          >
                            <option value="auto">Närmast lika</option>
                            {FONT_ROLES.map((f) => (
                              <option key={f} value={f}>
                                {FONT_ROLE_LABEL[f]}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <Farger candidates={candidates} reading={reading} onChange={onChange} />
        </div>
      </div>
    </section>
  );
}
