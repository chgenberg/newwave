"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FlerVal } from "@/components/newwave/craft/FlerVal";
import { Kryss } from "@/components/newwave/mall/Ruta";
import { useFar } from "@/components/newwave/Behorighet";
import type { MejlLage } from "@/lib/poc/klubbmejl";
import { AI_ETIKETT_TEXT } from "@/lib/ai/etikett";
import { mejlHinder } from "./SendMail";

const adresser = (n: number) => `${n} ${n === 1 ? "adress" : "adresser"}`;

/**
 * Det Craft gör med ett utkast: tittar på mejlet och skickar det till klubben – eller, när utskicket inte är påslaget,
 * laddar ner innehållspaketet, kopierar mejlet till sitt eget e-postprogram och markerar det som skickat. Med en
 * provadress inställd går mejlet dit i stället för till klubben. "Skriv om med AI" anropar språkmodellen, bara på
 * knapptryck, och syns bara när AI är på.
 */
export function DraftActions({
  id,
  zip,
  zipAllt,
  godkant,
  vantar,
  ai,
  forHand,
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
  /** Paketet med det godkända, och allt för internt bruk. */
  zip: string;
  zipAllt: string;
  /** Något i materialet är godkänt, så att paketet har ett innehåll. */
  godkant: boolean;
  /** AI-innehåll som en person måste godkänna innan mejlet kan skickas. */
  vantar: number;
  /** AI får skriva om texterna här. */
  ai: boolean;
  /** Texterna är ändrade för hand. */
  forHand: boolean;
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

  const far = useFar();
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
  const hinder = (far.publicera ? "" : "En granskare eller administratör skickar mejlen.") || mejlHinder(lage) || (till.length ? "" : "Klubben saknar e-postadress.") || (vantar ? `${vantar} ${vantar === 1 ? "del" : "delar"} gjord${vantar === 1 ? "" : "a"} med AI ska godkännas först.` : "");
  const line = sent && utskick && !utskick.prov ? `Skickat ${utskick.nar} till ${adresser(utskick.till)}` : !canAsk ? "" : hinder || (lage.prov ? `Provutskick till den inställda provadressen${utskick?.prov ? ` · senast ${utskick.nar}` : ""}` : "");

  // Huvudknappen: skicka när det går, annars ladda ner paketet (för att skicka från det egna e-postprogrammet).
  const skicka = canAsk && !hinder;
  const statusText = busy === "status" ? "Sparar…" : status === "skickat" ? "Markera som utkast" : "Markera som skickat";

  return (
    <div className="grid gap-2.5">
      {asking ? (
        <div className="grid gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
          <p className="text-[14.5px] font-semibold">
            Skicka till {adresser(till.length)} hos {klubb}?
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={send} className="m-knapp">
              Skicka
            </button>
            <button type="button" onClick={() => setAsking(false)} className="m-knapp-tyst">
              Avbryt
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {skicka ? (
            <button type="button" disabled={!!busy} onClick={() => (lage.prov ? send() : setAsking(true))} className="m-knapp">
              {busy === "mejl" ? "Skickar…" : lage.prov ? "Skicka prov" : "Skicka till klubben"}
            </button>
          ) : godkant ? (
            <a href={zip} download className="m-knapp">
              Ladda ner paketet
            </a>
          ) : (
            <a href="#material" className="m-knapp">
              Godkänn materialet
            </a>
          )}
          <button type="button" onClick={() => setPreview(true)} aria-haspopup="dialog" className="m-knapp-tyst">
            Visa mejlet
          </button>
          <FlerVal
            val={[
              ...(skicka && godkant ? [{ label: "Ladda ner paketet", href: zip, ladda: "" }] : []),
              { label: "Ladda ner allt, internt", href: zipAllt, ladda: "" },
              { label: "Kopiera mejlet", onClick: copy },
              { label: statusText, onClick: () => void (busy || call("status")) },
              ...(ai ? [{ label: busy === "ai" ? "Skriver om…" : "Skriv om med AI", onClick: () => void (busy || (forHand && !confirm("Texterna är ändrade för hand. Skriv om dem ändå?")) || call("ai")) }] : []),
            ]}
          />
        </div>
      )}
      {line ? (
        <p className="m-dam" title={mejlHinder(lage) && !sent && lage.saknas.length ? `Saknas: ${lage.saknas.join(", ")}` : undefined}>
          {line}
        </p>
      ) : null}
      {rewritten && !message ? <p className="m-dam">{AI_ETIKETT_TEXT}.</p> : null}
      {message ? (
        <p role="status" className={message.error ? "m-fel" : "text-[13.5px] font-semibold text-[var(--m-gron)]"}>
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
  // Mallens ruta från höger, bred, med mejlet under rubriken.
  return createPortal(
    <>
      <div className="m-skugga" aria-hidden onClick={onClose} />
      <div className="m-ruta m-ruta-bred flex flex-col overflow-hidden p-0" role="dialog" aria-modal="true" aria-label={`Mejlet till ${klubb}`}>
        <header className="grid gap-2 border-b border-[var(--m-line)] px-6 pb-4 pt-6 sm:px-7">
          <div className="flex items-start gap-3">
            <h2 className="m-rut-titel min-w-0 flex-1 text-[22px]">{amne}</h2>
            <button ref={close} type="button" onClick={onClose} aria-label="Stäng" className="m-rund m-kryss">
              <Kryss />
            </button>
          </div>
          <div className="flex items-end justify-between gap-3">
            <p className="m-dam min-w-0 [overflow-wrap:anywhere]">Till: {till.length ? till.join(", ") : <span className="text-[var(--m-danger)]">e-post saknas</span>}</p>
            <button
              type="button"
              onClick={() => {
                setLoaded(false);
                setText(!text);
              }}
              className="m-lank shrink-0 underline underline-offset-4"
            >
              {text ? "Visa mejlet" : "Visa som text"}
            </button>
          </div>
        </header>
        <div className="relative min-h-0 flex-1 bg-[var(--m-bg)]">
          {loaded ? null : <p className="m-dam absolute inset-x-0 top-10 text-center">Hämtar mejlet…</p>}
          {/* Mejlet visas instängt: inga skript, och länkarna öppnas i en ny flik. */}
          <iframe key={src} title={`Mejlet till ${klubb}`} src={src} sandbox="allow-popups allow-popups-to-escape-sandbox" onLoad={() => setLoaded(true)} className={`relative block h-full w-full border-0 ${text ? "bg-white" : ""} ${loaded ? "" : "opacity-0"}`} />
        </div>
      </div>
    </>,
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
    <div className="grid gap-5">
      <div className="m-falt">
        <label htmlFor="utkast-design">Publicerad design</label>
        <select id="utkast-design" value={designId} onChange={(e) => setDesignId(e.target.value)}>
          {designs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} · {d.clubIds.length} {d.clubIds.length === 1 ? "klubb" : "klubbar"}
            </option>
          ))}
        </select>
      </div>
      <button type="button" disabled={!!progress || !design} onClick={run} className={`m-knapp m-bred ${progress ? "m-vanta" : ""}`}>
        {progress ? `Skapar… ${progress}` : "Skapa innehåll och mejlutkast"}
      </button>
      {message ? (
        <p role="status" className={message.error ? "m-fel" : "text-[13.5px] font-semibold text-[var(--m-gron)]"}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
