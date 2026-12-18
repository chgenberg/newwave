"use client";

/* eslint-disable @next/next/no-img-element -- klubbens foto och mockups */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { TextKey } from "@/lib/newwave/clubShopContent";

export type TextField = { key: TextKey; label: string; hint: string; max: number; placeholder?: string; area?: boolean; type?: "email" | "tel" };
type Status = { kind: "idle" | "busy" | "ok" | "error"; text?: string };

async function save(clubId: string, body: unknown) {
  const res = await fetch(`/api/v1/newwave/clubshop/${clubId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(j.error ?? "Det gick inte att spara. Försök igen.");
}

function StatusLine({ status, shop }: { status: Status; shop: string }) {
  if (status.kind === "idle" || status.kind === "busy") return null;
  return (
    <p role="status" className={status.kind === "error" ? "m-fel" : "m-dam font-semibold text-[var(--m-gron)]"}>
      {status.text}{" "}
      {status.kind === "ok" ? (
        <Link href={shop} className="m-lank underline underline-offset-4">
          Visa butiken
        </Link>
      ) : null}
    </p>
  );
}

const BTN = "m-knapp";
const GHOST = "m-knapp-tyst";

/** Några av butikens texter; tomt fält tar bort texten. */
export function TextsEditor({ clubId, shop, fields, current, submit: label, saved }: { clubId: string; shop: string; fields: TextField[]; current: Partial<Record<TextKey, string>>; submit: string; saved: string }) {
  const router = useRouter();
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, current[f.key] ?? ""])));
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus({ kind: "busy" });
    try {
      await save(clubId, texts);
      setStatus({ kind: "ok", text: saved });
      router.refresh();
    } catch (err) {
      setStatus({ kind: "error", text: (err as Error).message });
    }
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-5 min-[700px]:grid-cols-2">
      {fields.map((f) => {
        const value = texts[f.key];
        const id = `${clubId}-${f.key}`;
        const props = {
          id,
          value,
          "aria-describedby": `${id}-hjalp`,
          maxLength: f.max,
          placeholder: f.placeholder,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            setTexts({ ...texts, [f.key]: e.target.value.replace(/[<>\n\r\t]/g, "") });
            setStatus({ kind: "idle" });
          },
        };
        return (
          <div key={f.key} className={`m-falt content-start ${f.area ? "min-[700px]:col-span-2" : ""}`}>
            <span className="flex items-baseline justify-between gap-3">
              <label htmlFor={id} className="m-oga-utan">
                {f.label}
              </label>
              <span aria-hidden className="m-num font-[family-name:var(--m-mono)] text-[10.5px] text-[var(--m-muted)]">
                {value.length}/{f.max}
              </span>
            </span>
            {f.area ? <textarea rows={3} {...props} className="resize-none py-3 leading-[1.45]" /> : <input type={f.type ?? "text"} {...props} />}
            <span id={`${id}-hjalp`} className="sr-only">
              {f.hint}
            </span>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3 min-[700px]:col-span-2">
        <button type="submit" disabled={status.kind === "busy"} className={BTN}>
          {status.kind === "busy" ? "Sparar …" : label}
        </button>
        <StatusLine status={status} shop={shop} />
      </div>
    </form>
  );
}

/** Fotot överst i butiken: eget, från klubbens webbplats eller inget. */
/** Fotot överst i butiken; `standard` är bilden butiken visar utan eget foto, t.ex. "bilden från klubbens webbplats". */
export function PhotoEditor({ clubId, shop, photo, own, standard, color }: { clubId: string; shop: string; photo?: string; own: boolean; standard?: string; color: string }) {
  const Standard = standard && standard[0].toUpperCase() + standard.slice(1);
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const run = async (task: () => Promise<void>, ok: string) => {
    setStatus({ kind: "busy" });
    try {
      await task();
      setStatus({ kind: "ok", text: ok });
      router.refresh();
    } catch (err) {
      setStatus({ kind: "error", text: (err as Error).message });
    }
  };
  const upload = (file: File) =>
    run(async () => {
      const body = new FormData();
      body.set("foto", file);
      const res = await fetch(`/api/v1/newwave/clubshop/${clubId}/foto`, { method: "POST", body });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Bilden gick inte att ladda upp.");
    }, "Fotot ligger nu överst i butiken.");

  return (
    <div className="grid gap-4 min-[760px]:grid-cols-[1.2fr_1fr] min-[760px]:items-center">
      <div className="relative aspect-[16/9] overflow-hidden rounded-[var(--m-r-sm)]" style={{ background: color }}>
        {photo ? <img src={photo} alt="Fotot överst i butiken" className="absolute inset-0 h-full w-full object-cover" /> : null}
        {status.kind === "busy" ? <span className="m-vanta absolute inset-0 grid place-items-center bg-black/40 text-[14px] font-semibold text-white">Laddar upp …</span> : null}
      </div>
      <div className="grid content-start gap-3">
        <p className="m-oga-utan">{own ? "Klubbens eget foto" : photo && Standard ? Standard : "Ingen bild"}</p>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void upload(f);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={status.kind === "busy"} onClick={() => input.current?.click()} className={BTN}>
            Ladda upp ett foto
          </button>
          {Standard && (own || !photo) ? (
            <button type="button" disabled={status.kind === "busy"} onClick={() => run(() => save(clubId, { photo: "hemsidan" }), `Butiken visar ${standard}.`)} className={GHOST}>
              {Standard}
            </button>
          ) : null}
          {photo ? (
            <button type="button" disabled={status.kind === "busy"} onClick={() => run(() => save(clubId, { photo: "ingen" }), "Fotot är borttaget.")} className={GHOST}>
              Ingen bild
            </button>
          ) : null}
        </div>
        <StatusLine status={status} shop={shop} />
      </div>
    </div>
  );
}

export type AssortmentItem = { id: string; name: string; group: string; image: string; price: string };

/** Vilka varor som syns i butiken och hos Intersport. */
export function AssortmentEditor({ clubId, shop, items, hidden: initial }: { clubId: string; shop: string; items: AssortmentItem[]; hidden: string[] }) {
  const router = useRouter();
  const [hidden, setHidden] = useState(() => new Set(initial));
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const dirty = hidden.size !== initial.length || initial.some((h) => !hidden.has(h));
  const groups = [...new Set(items.map((i) => i.group))];
  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setHidden(next);
    setStatus({ kind: "idle" });
  };
  const submit = async () => {
    setStatus({ kind: "busy" });
    try {
      await save(clubId, { hidden: [...hidden] });
      setStatus({ kind: "ok", text: "Sparat." });
      router.refresh();
    } catch (err) {
      setStatus({ kind: "error", text: (err as Error).message });
    }
  };
  return (
    <div>
      <div className="sticky top-[var(--m-topp,0px)] z-10 -mx-1 flex flex-wrap items-center gap-3 bg-[var(--m-bg)]/95 px-1 py-2 backdrop-blur">
        <p className="m-dam">
          <b className="text-[var(--m-ink)]">{items.length - hidden.size}</b> av {items.length} varor visas
        </p>
        <button type="button" disabled={!dirty || status.kind === "busy"} onClick={submit} className={`${BTN} m-liten ml-auto`}>
          {status.kind === "busy" ? "Sparar …" : "Spara sortimentet"}
        </button>
        <StatusLine status={status} shop={shop} />
      </div>
      {groups.map((g) => (
        <div key={g} className="mt-5">
          <p className="m-oga-utan px-1">{g}</p>
          <ul className="mt-3 grid grid-cols-2 gap-2.5 min-[600px]:grid-cols-4 min-[1000px]:grid-cols-6">
            {items
              .filter((i) => i.group === g)
              .map((i) => {
                const off = hidden.has(i.id);
                return (
                  <li key={i.id} className="min-w-0">
                    <button type="button" aria-pressed={!off} onClick={() => toggle(i.id)} className={`m-kort group block w-full p-2 text-left transition-[box-shadow,opacity] ${off ? "opacity-70" : "hover:shadow-[inset_0_0_0_1px_var(--m-ink)]"}`}>
                      <span className="m-bild relative block aspect-square">
                        <img src={i.image} alt="" loading="lazy" className={`transition-opacity ${off ? "opacity-35 grayscale" : ""}`} />
                        <span className={`m-marke absolute right-1.5 top-1.5 h-[22px] px-2 text-[11px] ${off ? "m-gra" : "m-gron"}`}>{off ? "Dold" : "Visas"}</span>
                      </span>
                      <span className={`mt-2 block truncate px-1 text-[13px] font-semibold ${off ? "text-[var(--m-muted)]" : ""}`}>{i.name}</span>
                      <span className="m-num block px-1 pb-0.5 text-[12.5px] text-[var(--m-muted)]">{i.price}</span>
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </div>
  );
}
