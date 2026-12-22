"use client";

import { useCallback, useEffect, useState } from "react";
import { Konceptlank } from "@/components/koppling/Shoplank";
import type { TemplateInput } from "@/lib/newwave/wordmark/schema";
import { type WordmarkVariant, wordmarkUrlNu } from "@/lib/newwave/wordmark/spec";
import { readLogoFile } from "../studio/readLogoFile";
import { Draft, type FromImport, IMG, ImportPanel, post, type SavedTemplate, tile } from "./DesignImport";
import { Kryss } from "@/components/newwave/mall/Ruta";
import { FlerVal } from "./FlerVal";
import { Fold } from "./Fold";
import { Toast } from "./SearchBox";
import { WordmarkClubs } from "./WordmarkClubs";
import { WordmarkDetail } from "./WordmarkDetail";
import { WordmarkQueue } from "./WordmarkQueue";
import { WordmarkStudio } from "./WordmarkStudio";

type Stat = { picks: number; orders: number; favorites: number; score: number; weak: boolean };
type Listed = { id: string; name: string; style: string; source: string; stats?: Stat };
type Sort = "fit" | "popular";
type ClubInfo = { prefs: { favorites: string[]; approved?: { at: string; by: string } }; issues: { id: string; level: "fel" | "varning" | "info"; text: string }[] };
export type LabClub = { id: string; name: string };

/** Med en klubb kommer mallarna i ordning efter hur väl de passar klubbens namn; `popular` sorterar efter klubbarnas val. */
const fetchList = async (club: string | undefined, sort: Sort): Promise<Listed[]> => {
  const q = new URLSearchParams({ ...(club ? { c: club } : {}), ...(sort === "popular" ? { sort } : {}) });
  const res = await fetch(`/api/v1/newwave/wordmark/templates?${q}`);
  const json = (await res.json().catch(() => null)) as { templates: Listed[] } | null;
  return json?.templates ?? [];
};

const TOOLS = [
  { id: "import", label: "Gör en design för flera klubbar" },
  { id: "agent", label: "Inspirationsbank" },
  { id: "queue", label: "Granskningskö" },
] as const;
type Tool = (typeof TOOLS)[number]["id"];

/** Val, favoriter och beställningar; de mest valda märks, och de minst valda inbyggda föreslås för utfasning. */
function StatLine({ s, top }: { s?: Stat; top: boolean }) {
  if (!s) return null;
  return (
    <div className="m-dam flex flex-wrap items-center gap-1.5 text-[12.5px]">
      {top ? <span className="m-marke m-gron">Populär</span> : null}
      {s.weak ? (
        <span title="Bland de minst valda – byt ut eller ta bort" className="m-marke m-orange">
          Lite vald
        </span>
      ) : null}
      <span>
        {s.picks} val · {s.favorites} favoriter · {s.orders} beställda
      </span>
    </div>
  );
}

/** Kontrollerna och klubbens eget godkännande för klubben i fokus. */
function FocusInfo({ club, info }: { club: LabClub; info: ClubInfo | null }) {
  if (!info) return null;
  const issues = info.issues.filter((i) => i.level !== "info");
  return (
    <div className="m-kort flex flex-wrap items-start gap-x-5 gap-y-3 px-6 py-4">
      <span className={info.prefs.approved ? "m-marke m-gron" : "m-marke"}>
        {info.prefs.approved ? `Godkänd av klubben (${info.prefs.approved.by})` : "Inte godkänd av klubben"}
        {info.prefs.favorites.length ? ` · ${info.prefs.favorites.length} favoriter` : ""}
      </span>
      {issues.length ? (
        <ul className="flex min-w-0 flex-1 flex-col gap-1 text-[14px]">
          {issues.map((i) => (
            <li key={i.id} className={i.level === "fel" ? "font-semibold text-[var(--m-danger)]" : "font-semibold text-[var(--m-orange)]"}>
              {i.text}
            </li>
          ))}
        </ul>
      ) : (
        <span className="m-dam flex-1">Inga anmärkningar.</span>
      )}
      <Konceptlank href={`/newwave/klubbar/${club.id}`} className="m-lank shrink-0">
        Klubbens sida ↗
      </Konceptlank>
    </div>
  );
}

function Variant({ value, onChange }: { value: WordmarkVariant; onChange: (v: WordmarkVariant) => void }) {
  return (
    <div className="m-filter" role="group" aria-label="Plaggets färg">
      {(["light", "dark"] as const).map((v) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>
          {v === "light" ? "Ljust plagg" : "Mörkt plagg"}
        </button>
      ))}
    </div>
  );
}

/** Var klubbkollektionen öppnas med ett wordmark förvalt: nästa steg efter att ett wordmark är sparat. */
export const kollektionMed = (id: string) => `/newwave/craft/klubbkollektion?mall=${encodeURIComponent(id)}`;

/**
 * `open`: verktygen står utfällda från början, när någon kommer hit för att ladda upp ett eget märke.
 * `enkel`: klubbflödet (lib/poc/urval.ts). Sidan har då bara uppladdningen och de egna wordmarken, och ett sparat
 * wordmark leder rakt till klubbkollektionen – den enda vägen till klubbarna, genom plagg, granskning och godkännande.
 * `ai`: vilka AI-funktioner som är på. Utan läsagenten pekas namnet ut för hand; utan mallagenten finns ingen inspirationsbank.
 */
export function WordmarkLab({ clubs, open = false, enkel = false, ai = { lasning: true, wordmark: true } }: { clubs: LabClub[]; open?: boolean; enkel?: boolean; ai?: { lasning: boolean; wordmark: boolean } }) {
  const [list, setList] = useState<Listed[] | null>(null);
  const [variant, setVariant] = useState<WordmarkVariant>("light");
  const [worn, setWorn] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [focus, setFocus] = useState<LabClub | null>(null);
  const [sort, setSort] = useState<Sort>("fit");
  const [tool, setTool] = useState<Tool>("import");
  const [detail, setDetail] = useState<Listed | null>(null);
  const [info, setInfo] = useState<{ id: string; data: ClubInfo | null } | null>(null);
  const [editing, setEditing] = useState<{ template: TemplateInput; source: "import" | "agent"; from?: FromImport; /** Det sparade wordmarket som ändras. */ kopia?: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const closeDetail = useCallback(() => setDetail(null), []);

  const load = useCallback(async () => setList(await fetchList(focus?.id, sort)), [focus, sort]);
  useEffect(() => {
    let live = true;
    fetchList(focus?.id, sort).then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, [focus, sort]);
  useEffect(() => {
    if (!focus) return;
    let live = true;
    fetch(`/api/v1/newwave/wordmark/club/${focus.id}`)
      .then((r) => (r.ok ? (r.json() as Promise<ClubInfo>) : null))
      .then((data) => live && setInfo({ id: focus.id, data }));
    return () => {
      live = false;
    };
  }, [focus]);
  const focusInfo = focus && info?.id === focus.id ? info.data : null;
  const favs = new Set(focusInfo?.prefs.favorites ?? []);
  const topIds = new Set(
    [...(list ?? [])]
      .filter((t) => t.stats)
      .sort((a, b) => b.stats!.score - a.stats!.score)
      .slice(0, 3)
      .map((t) => t.id),
  );
  const pickFocus = (c: LabClub | null) => {
    setFocus(c);
    if (c) window.scrollTo({ top: document.getElementById("nw-wm-gallery")?.offsetTop ?? 0, behavior: "smooth" });
  };

  const save = async (template: TemplateInput, source: "import" | "agent", kopia?: string) => {
    const { template: saved } = await post<{ template: Listed & SavedTemplate }>("/api/v1/newwave/wordmark/templates", { template, source, kopia });
    await load();
    if (!enkel) setToast(`"${saved.name}" finns nu bland wordmarken i Designa`);
    return saved;
  };
  /** En sparad design öppnas som en kopia; originalet finns kvar tills någon tar bort det. */
  const edit = async (t: Listed) => {
    const res = await fetch(`/api/v1/newwave/wordmark/templates?id=${encodeURIComponent(t.id)}`);
    const json = (await res.json().catch(() => null)) as { template?: TemplateInput } | null;
    if (!json?.template) return setToast(`Kunde inte öppna "${t.name}"`);
    setEditing({ template: { ...json.template, name: `${t.name} – kopia`.slice(0, 40) }, source: t.source === "agent" ? "agent" : "import", kopia: t.id });
  };
  const remove = async (t: Listed) => {
    const res = await fetch(`/api/v1/newwave/wordmark/templates?id=${encodeURIComponent(t.id)}`, { method: "DELETE" });
    if (!res.ok) return setToast(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `Kunde inte ta bort "${t.name}"`);
    await load();
    setToast(`"${t.name}" är borttaget`);
  };

  const own = list?.filter((t) => t.source !== "inbyggd") ?? [];
  const spec = (template: string) => ({ template, icon: true, ornament: true, worn });
  /** Sparat i klubbflödet: vidare till klubbkollektionen med wordmarket valt. */
  const vidare = (t: SavedTemplate) => window.location.assign(kollektionMed(t.id));
  const studio = editing ? (
    <WordmarkStudio
      initial={editing.template}
      from={editing.from}
      clubs={focus && !clubs.some((c) => c.id === focus.id) ? [focus, ...clubs] : clubs}
      onSave={(t) => save(t, editing.source, editing.kopia)}
      onClose={() => setEditing(null)}
      onKlar={enkel ? vidare : undefined}
    />
  ) : null;
  /** Ett eget wordmark med ett kort, ett mellanlångt och ett långt klubbnamn; det som behövs sällan ligger under tre punkter. */
  const ettEget = (t: Listed, v: WordmarkVariant, i: number) => (
    <li key={t.id} className="m-kort m-upp flex min-w-0 flex-col gap-3 p-4" style={{ "--i": Math.min(i, 8) } as React.CSSProperties}>
      <div className="flex min-h-9 items-center gap-2">
        <p className="min-w-0 flex-1 truncate pl-1 font-bold">
          {t.name}
          {enkel ? null : <span className="font-normal text-[var(--m-muted)]"> · {t.style}</span>}
        </p>
        {!enkel && t.source !== "inbyggd" ? <span className="m-marke">{t.source === "agent" ? "Från agenten" : "Importerad"}</span> : null}
        {enkel ? (
          <a href={kollektionMed(t.id)} className="m-knapp-tyst m-liten">
            Välj plagg och klubbar
          </a>
        ) : null}
        <FlerVal liten label={`Fler val för ${t.name}`} val={[{ label: "Redigera i studion", onClick: () => void edit(t) }, ...(enkel || t.source !== "inbyggd" ? [{ label: "Ta bort", fara: true, onClick: () => void remove(t) }] : [])]} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        {clubs.map((c) => (
          <figure key={c.id} className="min-w-0">
            <div className={tile(v)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- ritas per klubb */}
              <img src={wordmarkUrlNu(spec(t.id), c.id, v, 480)} alt={`${t.name} med ${c.name}`} loading="lazy" className={IMG} />
            </div>
            <figcaption className="m-dam mt-1.5 truncate px-0.5 text-[12.5px]">{c.name}</figcaption>
          </figure>
        ))}
      </div>
      {enkel ? null : <StatLine s={t.stats} top={topIds.has(t.id)} />}
    </li>
  );
  if (enkel)
    return (
      <>
        <ImportPanel lasagent={ai.lasning} clubs={clubs} variant="light" enkel onKlar={vidare} onSave={(t) => save(t, "import")} onEdit={(template, from) => setEditing({ template, source: "import", from })} />
        <section aria-labelledby="nw-wm-egna" className="mt-4 flex flex-col gap-[14px]">
          <div className="flex items-center gap-3 px-1">
            <h2 id="nw-wm-egna" className="m-rubrik2">
              Era wordmarks
            </h2>
            {own.length ? <span className="m-antal">{own.length}</span> : null}
          </div>
          {list && !own.length ? <p className="m-kort m-dam px-6 py-6">Inga egna wordmarks än.</p> : null}
          <ul className="grid gap-[14px] min-[900px]:grid-cols-2">{own.map((t, i) => ettEget(t, "light", i))}</ul>
        </section>
        {studio}
        <Toast message={toast} onClose={closeToast} />
      </>
    );
  return (
    <>
      {/* Verktygen ligger kvar monterade, så att uppladdningar och förslag finns kvar när man byter flik. */}
      <Fold title="Skapa och granska wordmarks" defaultOpen={open}>
        <div className="m-filter" role="group" aria-label="Verktyg">
          {TOOLS.filter((t) => ai.wordmark || t.id !== "agent").map((t) => (
            <button key={t.id} type="button" aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="mt-5" hidden={tool !== "import"}>
          <ImportPanel lasagent={ai.lasning} clubs={clubs} variant={variant} onSave={(t) => save(t, "import")} onEdit={(template, from) => setEditing({ template, source: "import", from })} />
        </div>
        {ai.wordmark ? (
          <div className="mt-5" hidden={tool !== "agent"}>
            <AgentPanel clubs={clubs} variant={variant} onSave={(t) => save(t, "agent")} onEdit={(template) => setEditing({ template, source: "agent" })} />
          </div>
        ) : null}
        <div className="mt-5" hidden={tool !== "queue"}>
          <WordmarkQueue onFocus={pickFocus} />
        </div>
      </Fold>

      <WordmarkClubs selected={focus ? [focus] : []} onToggle={(c) => setFocus(focus?.id === c.id ? null : c)} />

      <section id="nw-wm-gallery" className="mt-4 flex scroll-mt-20 flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex min-w-0 items-center gap-3">
            <h2 className="m-rubrik2 truncate">{focus ? `Alla wordmarks för ${focus.name}` : "Alla wordmarks"}</h2>
            <span className="m-dam shrink-0">{list ? `${list.length}${own.length ? ` · ${own.length} egna` : ""}` : "Hämtar…"}</span>
          </div>
        </div>
        <div className="m-verktyg">
          {focus ? (
            <button type="button" onClick={() => setFocus(null)} className="m-knapp-tyst m-liten">
              Visa exempelklubbarna
            </button>
          ) : null}
          <div className="m-filter" role="group" aria-label="Ordning">
            <button type="button" aria-pressed={sort === "fit"} onClick={() => setSort("fit")}>
              {focus ? "Bäst passform" : "Standard"}
            </button>
            <button type="button" aria-pressed={sort === "popular"} onClick={() => setSort("popular")}>
              Populärast
            </button>
          </div>
          <Variant value={variant} onChange={setVariant} />
          <div className="m-filter">
            <button type="button" aria-pressed={worn} onClick={() => setWorn((w) => !w)}>
              Slitet tryck
            </button>
          </div>
        </div>
        {focus ? <FocusInfo club={focus} info={focusInfo} /> : null}
        {focus ? (
          <ul className="grid grid-cols-2 gap-[14px] min-[700px]:grid-cols-3 min-[1100px]:grid-cols-4">
            {(list ?? []).map((t, i) => (
              <li key={t.id} className="m-kort m-upp flex min-w-0 flex-col gap-2 p-3" style={{ "--i": Math.min(i, 8) } as React.CSSProperties}>
                <button type="button" onClick={() => setDetail(t)} aria-label={`${t.name}: tryckfiler, pris och digitalt`} className={`${tile(variant)} w-full`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- ritas per klubb */}
                  <img src={wordmarkUrlNu(spec(t.id), focus.id, variant, 480)} alt={`${t.name} med ${focus.name}`} loading="lazy" className={IMG} />
                  {favs.has(t.id) ? <span className="m-marke m-rosa absolute right-1.5 top-1.5">♥ Klubbens favorit</span> : null}
                </button>
                <div className="flex items-center gap-1.5">
                  <p className="min-w-0 flex-1 truncate pl-0.5 text-[13.5px] font-bold">
                    {t.name} <span className="font-normal text-[var(--m-muted)]">· {t.style}</span>
                  </p>
                  <FlerVal
                    liten
                    label={`Fler val för ${t.name}`}
                    val={[
                      { label: "Redigera i studion", onClick: () => void edit(t) },
                      { label: "Ladda ner PNG", href: wordmarkUrlNu(spec(t.id), focus.id, variant, 3543), ladda: `${focus.id}-${t.id}-${variant === "dark" ? "morkt" : "ljust"}${worn ? "-slitet" : ""}.png` },
                    ]}
                  />
                </div>
                <StatLine s={t.stats} top={topIds.has(t.id)} />
              </li>
            ))}
          </ul>
        ) : (
          <ul className="grid gap-[14px] min-[900px]:grid-cols-2">{(list ?? []).map((t, i) => ettEget(t, variant, i))}</ul>
        )}
      </section>
      {detail && focus ? <WordmarkDetail spec={spec(detail.id)} name={detail.name} club={focus} onClose={closeDetail} /> : null}
      {studio}
      <Toast message={toast} onClose={closeToast} />
    </>
  );
}

function AgentPanel({ clubs, variant, onSave, onEdit }: { clubs: LabClub[]; variant: WordmarkVariant; onSave: (t: TemplateInput) => Promise<unknown>; onEdit: (t: TemplateInput) => void }) {
  const [refs, setRefs] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [proposals, setProposals] = useState<TemplateInput[]>([]);
  const [sketchClub, setSketchClub] = useState(clubs[0]?.id ?? "");
  const [sketch, setSketch] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "agent" | "sketch">("");
  const [error, setError] = useState("");

  const add = async (files: FileList | null) => {
    setError("");
    try {
      const read = await Promise.all([...(files ?? [])].slice(0, 3 - refs.length).map(readLogoFile));
      setRefs((r) => [...r, ...read].slice(0, 3));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte läsa bilden.");
    }
  };
  const propose = async (popular = false) => {
    setBusy("agent");
    setError("");
    try {
      const { templates } = await post<{ templates: TemplateInput[] }>("/api/v1/newwave/wordmark/agent", { images: popular ? [] : refs, note: note.trim() || undefined, ...(popular ? { popular: true } : {}) });
      setProposals(templates);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte ta fram förslag.");
    } finally {
      setBusy("");
    }
  };
  const draw = async () => {
    setBusy("sketch");
    setError("");
    try {
      const { url } = await post<{ url: string }>("/api/v1/newwave/wordmark/sketch", { image: refs[0], club: sketchClub, note: note.trim() || undefined });
      setSketch(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte skissa.");
    } finally {
      setBusy("");
    }
  };
  const takeSketch = async (url: string) => {
    const blob = await (await fetch(url)).blob();
    const data = await readLogoFile(new File([blob], "skiss.png", { type: blob.type || "image/png" }));
    setRefs((r) => [...r, data].slice(0, 3));
  };
  const accept = async (t: TemplateInput) => {
    setError("");
    try {
      await onSave(t);
      setProposals((p) => p.filter((x) => x !== t));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte spara.");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {refs.map((r, i) => (
          <span key={i} className="m-bild grid-rows-1 h-20 w-20 p-1.5 shadow-[inset_0_0_0_1px_var(--m-line)]">
            {/* eslint-disable-next-line @next/next/no-img-element -- uppladdad referens */}
            <img src={r} alt={`Referens ${i + 1}`} className="absolute inset-1.5 h-[calc(100%-12px)] w-[calc(100%-12px)] object-contain" />
            <button type="button" aria-label={`Ta bort referens ${i + 1}`} onClick={() => setRefs((x) => x.filter((_, j) => j !== i))} className="m-rund m-kryss absolute right-1 top-1 h-6 w-6 bg-[var(--m-surface)] [&_svg]:h-3 [&_svg]:w-3">
              <Kryss />
            </button>
          </span>
        ))}
        {refs.length < 3 ? (
          <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-[var(--m-r-sm)] border border-dashed border-[var(--m-line-2)] text-center text-[13px] font-semibold leading-tight transition-colors hover:bg-[var(--m-hov)]">
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" multiple className="sr-only" onChange={(e) => void add(e.target.files).finally(() => (e.target.value = ""))} />+ Referens
          </label>
        ) : null}
      </div>
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Önskemål, t.ex. mer retro, inget märke, två rader" aria-label="Önskemål till agenten" className="m-in" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!refs.length || Boolean(busy)} onClick={() => void propose()} className="m-knapp">
          {busy === "agent" ? "Agenten tittar…" : "Föreslå mallar"}
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => void propose(true)} title="Utan referenser: nya varianter av de mallar klubbarna väljer mest" className="m-knapp-tyst">
          Fler som de populäraste
        </button>
        <span className="mx-1 h-6 w-px bg-[var(--m-line-2)]" aria-hidden />
        <select value={sketchClub} onChange={(e) => setSketchClub(e.target.value)} aria-label="Klubb för skissen" className="m-in w-auto pr-9">
          {clubs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button type="button" disabled={!refs.length || Boolean(busy)} onClick={() => void draw()} className="m-knapp-tyst">
          {busy === "sketch" ? "Skissar…" : "Skissa med AI"}
        </button>
      </div>
      {error ? <p className="m-fel">{error}</p> : null}

      {proposals.map((t, i) => (
        <div key={`${t.id}-${i}`} className="m-kort m-upp p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="pl-1 font-bold">
              {t.name} <span className="font-normal text-[var(--m-muted)]">· förslag från agenten</span>
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => void accept(t)} className="m-knapp m-liten">
                Lägg till
              </button>
              <button type="button" onClick={() => onEdit(t)} className="m-knapp-tyst m-liten">
                Redigera
              </button>
              <button type="button" onClick={() => setProposals((p) => p.filter((x) => x !== t))} className="m-knapp-tyst m-liten">
                Skippa
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {clubs.map((c) => (
              <Draft key={c.id} template={t} club={c} variant={variant} />
            ))}
          </div>
        </div>
      ))}

      {sketch ? (
        <figure className="m-upp w-full max-w-[360px]">
          {/* eslint-disable-next-line @next/next/no-img-element -- AI-skiss */}
          <img src={sketch} alt="AI-skiss av ett wordmark" className="w-full rounded-[var(--m-r-sm)] bg-[var(--m-bild)] shadow-[inset_0_0_0_1px_var(--m-line)]" />
          <figcaption className="mt-2 flex items-center gap-2">
            <span className="m-marke m-lila">AI-skiss</span>
            <span className="m-dam">Inspiration – inte för tryck.</span>
          </figcaption>
          {refs.length < 3 ? (
            <button type="button" onClick={() => void takeSketch(sketch)} className="m-knapp-tyst m-liten mt-3">
              Använd som referens
            </button>
          ) : null}
        </figure>
      ) : null}
    </div>
  );
}
