"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MejlLage } from "@/lib/poc/klubbmejl";
import { mejlHinder } from "./SendMail";

const adresser = (n: number) => `${n} ${n === 1 ? "adress" : "adresser"}`;

/**
 * Det Craft gör med ett utkast: tittar på mejlet och skickar det till klubben – eller, när utskicket inte är påslaget,
 * laddar ner innehållspaketet, kopierar mejlet till sitt eget e-postprogram och markerar det som skickat. Med en
 * provadress inställd går mejlet dit i stället för till klubben. "Skriv om med AI" anropar språkmodellen, bara på
 * knapptryck.
 */
export function DraftActions({
  id,
  zip,
  mail,
  status,
  rewritten,
  klubb,
  till,
  amne,
  lage,
  utskick,
}: {
  id: string;
  zip: string;
  mail: string;
  status: "utkast" | "skickat";
  rewritten?: boolean;
  /** Klubbens namn, mottagarna och ämnet: för förhandsvisningen och frågan före utskicket. */
  klubb: string;
  till: string[];
  amne: string;
  lage: MejlLage;
  /** Det som skickats härifrån: när (som text), till hur många adresser och om det var ett prov. */
  utskick?: { nar: string; till: number; prov: boolean };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"" | "status" | "ai" | "mejl">("");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const [preview, setPreview] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(mail);
      setMessage({ text: "Mejlet är kopierat – klistra in det i ditt e-postprogram och bifoga paketet." });
    } catch {
      setMessage({ text: "Kunde inte kopiera. Markera texten och kopiera den själv.", error: true });
    }
  };

  const call = async (kind: "status" | "ai") => {
    setBusy(kind);
    setMessage(null);
    try {
      const res =
        kind === "status"
          ? await fetch(`/api/v1/craft/innehall/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: status === "skickat" ? "utkast" : "skickat" }) })
          : await fetch(`/api/v1/craft/innehall/${id}/ai`, { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Något gick fel.");
      if (kind === "ai") setMessage({ text: "Texterna är omskrivna." });
      router.refresh();
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "Något gick fel.", error: true });
    } finally {
      setBusy("");
    }
  };

  const send = async () => {
    setAsking(false);
    setBusy("mejl");
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/craft/innehall/${id}/mejl`, { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as { skickat?: boolean; prov?: boolean; antal?: number; error?: string };
      if (!res.ok || !json.skickat) throw new Error(json.error ?? "Mejlet gick inte att skicka.");
      setMessage({ text: json.prov ? "Provet är skickat till provadressen." : `Skickat till ${adresser(json.antal ?? till.length)}.` });
      router.refresh();
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "Mejlet gick inte att skicka.", error: true });
    } finally {
      setBusy("");
    }
  };

  // Ett utkast som är skickat skickas inte igen; ett prov går alltid att skicka.
  const sent = status === "skickat";
  const canAsk = lage.prov || !sent;
  const hinder = mejlHinder(lage) || (till.length ? "" : "Klubben saknar e-postadress.");
  const line = sent && utskick && !utskick.prov ? `Skickat ${utskick.nar} till ${adresser(utskick.till)}` : !canAsk ? "" : hinder || (lage.prov ? `Provutskick till den inställda provadressen${utskick?.prov ? ` · senast ${utskick.nar}` : ""}` : "");

  return (
    <div className="flex flex-col gap-2">
      {asking ? (
        <div className="flex max-w-[560px] flex-col gap-2 rounded-[22px] border border-[var(--nw-line)] p-3 sm:p-4">
          <p className="text-[14px] font-medium text-[var(--nw-ink)]">
            Skicka till {adresser(till.length)} hos {klubb}?
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={send} className="nw-btn">
              Skicka
            </button>
            <button type="button" onClick={() => setAsking(false)} className="nw-btn nw-btn-ghost">
              Avbryt
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canAsk ? (
            <button type="button" disabled={!!busy || !!hinder} onClick={() => (lage.prov ? send() : setAsking(true))} className={`nw-btn disabled:opacity-50 ${hinder ? "nw-btn-ghost" : ""}`}>
              {busy === "mejl" ? "Skickar…" : lage.prov ? "Skicka prov" : "Skicka till klubben"}
            </button>
          ) : null}
          <button type="button" onClick={() => setPreview(true)} aria-haspopup="dialog" className="nw-btn nw-btn-ghost">
            Visa mejlet
          </button>
        </div>
      )}
      {line ? (
        <p className="text-[12.5px] text-[var(--nw-muted)]" title={mejlHinder(lage) && !sent && lage.saknas.length ? `Saknas: ${lage.saknas.join(", ")}` : undefined}>
          {line}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <a href={zip} download className={`nw-btn ${canAsk && !hinder ? "nw-btn-ghost" : ""}`}>
          Ladda ner innehållspaketet
        </a>
        <button type="button" onClick={copy} className="nw-btn nw-btn-ghost">
          Kopiera mejlet
        </button>
        <button type="button" disabled={!!busy} onClick={() => call("status")} className="nw-btn nw-btn-ghost disabled:opacity-50">
          {busy === "status" ? "Sparar…" : status === "skickat" ? "Markera som utkast" : "Markera som skickat"}
        </button>
        <button type="button" disabled={!!busy} onClick={() => call("ai")} className="nw-btn nw-btn-ghost disabled:opacity-50" title="Texterna till Instagram, Facebook och nyhetsbrevet skrivs om av gpt-5-mini">
          {busy === "ai" ? "Skriver om…" : "Skriv om med AI"}
        </button>
      </div>
      {rewritten && !message ? <p className="text-[12.5px] text-[var(--nw-muted)]">Texterna är omskrivna med AI.</p> : null}
      {message ? (
        <p role="status" className={`text-[13px] ${message.error ? "text-[#9B1C1C]" : "text-[#1E6B34]"}`}>
          {message.text}
        </p>
      ) : null}
      {preview ? <MejlVy id={id} klubb={klubb} till={till} amne={amne} onClose={() => setPreview(false)} /> : null}
    </div>
  );
}

/** Mejlet som klubben får det, i en ruta ovanpå sidan: mottagarna och ämnet, och under dem mejlet från förhandsvisningens route. */
function MejlVy({ id, klubb, till, amne, onClose }: { id: string; klubb: string; till: string[]; amne: string; onClose: () => void }) {
  const [text, setText] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  const src = `/api/v1/craft/innehall/${id}/mejl${text ? "?text=1" : ""}`;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={`Mejlet till ${klubb}`} onClick={onClose}>
      <div className="nw-pop flex h-[94vh] w-full max-w-[700px] flex-col overflow-hidden rounded-t-[24px] bg-white shadow-[0_40px_120px_-30px_rgba(0,0,0,0.6)] sm:h-[92vh] sm:rounded-[24px]" onClick={(e) => e.stopPropagation()}>
        <header className="border-b border-[var(--nw-line)] px-4 pb-3 pt-4 sm:px-6">
          <div className="flex items-start gap-3">
            <h2 className="min-w-0 flex-1 text-[16px] font-semibold leading-snug text-[var(--nw-ink)] sm:text-[17px]">{amne}</h2>
            <button ref={close} type="button" onClick={onClose} aria-label="Stäng" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--nw-soft)] text-[var(--nw-ink)] transition hover:bg-[var(--nw-soft-2)]">
              <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 fill-none stroke-current" strokeWidth="2.2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div className="mt-1.5 flex items-end justify-between gap-3 text-[13px]">
            <p className="min-w-0 text-[var(--nw-muted)] [overflow-wrap:anywhere]">Till: {till.length ? till.join(", ") : <span className="text-[#9B1C1C]">e-post saknas</span>}</p>
            <button
              type="button"
              onClick={() => {
                setLoaded(false);
                setText(!text);
              }}
              className="shrink-0 font-medium text-[var(--nw-ink)] underline underline-offset-4"
            >
              {text ? "Visa mejlet" : "Visa som text"}
            </button>
          </div>
        </header>
        <div className="relative min-h-0 flex-1 bg-[#F2F2F4]">
          {loaded ? null : <p className="absolute inset-x-0 top-10 text-center text-[13px] text-[var(--nw-muted)]">Hämtar mejlet…</p>}
          {/* Mejlet visas instängt: inga skript, och länkarna öppnas i en ny flik. */}
          <iframe key={src} title={`Mejlet till ${klubb}`} src={src} sandbox="allow-popups allow-popups-to-escape-sandbox" onLoad={() => setLoaded(true)} className={`relative block h-full w-full border-0 ${text ? "bg-white" : ""} ${loaded ? "" : "opacity-0"}`} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Skapar innehåll och mejlutkast för en publicerad design, i omgångar om 250 klubbar. */
export function CreateDrafts({ designs }: { designs: { id: string; name: string; clubIds: string[] }[] }) {
  const router = useRouter();
  const [designId, setDesignId] = useState(designs[0]?.id ?? "");
  const [progress, setProgress] = useState<string>("");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  if (!designs.length) return null;
  const design = designs.find((d) => d.id === designId);

  const run = async () => {
    if (!design) return;
    setMessage(null);
    let drafts = 0;
    let noEmail = 0;
    try {
      for (let i = 0; i < design.clubIds.length; i += 250) {
        setProgress(`${Math.min(i + 250, design.clubIds.length)} av ${design.clubIds.length} klubbar…`);
        const res = await fetch("/api/v1/craft/innehall", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId: design.id, clubIds: design.clubIds.slice(i, i + 250) }) });
        const json = (await res.json().catch(() => ({}))) as { drafts?: number; missingEmail?: number; error?: string };
        if (!res.ok) throw new Error(json.error ?? "Kunde inte skapa utkasten.");
        drafts += json.drafts ?? 0;
        noEmail += json.missingEmail ?? 0;
      }
      setMessage({ text: `${drafts} utkast klara${noEmail ? `, ${noEmail} utan e-post i registret` : ""}.` });
      router.push(`/newwave/craft/utskick?design=${encodeURIComponent(design.id)}`);
      router.refresh();
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "Kunde inte skapa utkasten.", error: true });
    } finally {
      setProgress("");
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1 sm:max-w-[420px]">
          <span className="sr-only">Publicerad design</span>
          <select
            value={designId}
            onChange={(e) => setDesignId(e.target.value)}
            className="h-10 w-full appearance-none truncate rounded-full bg-[var(--nw-soft)] pl-4 pr-9 text-[14px] font-medium text-[var(--nw-ink)] outline-none focus:ring-2 focus:ring-[var(--club)]"
          >
            {designs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} · {d.clubIds.length} {d.clubIds.length === 1 ? "klubb" : "klubbar"}
              </option>
            ))}
          </select>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--nw-muted)]" aria-hidden>
            <path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </label>
        <button type="button" disabled={!!progress || !design} onClick={run} className="nw-btn shrink-0 disabled:opacity-50">
          {progress ? `Skapar… ${progress}` : "Skapa innehåll och mejlutkast"}
        </button>
      </div>
      {message ? (
        <p role="status" className={`text-[13px] ${message.error ? "text-[#9B1C1C]" : "text-[#1E6B34]"}`}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
