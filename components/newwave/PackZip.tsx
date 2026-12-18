"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { OFFICE_MAIL_CONTENTS, officeMailHtml, officeMailSubject } from "@/lib/newwave/officeMail";
import { buildPackZip, type ZipPack, zipName } from "@/lib/newwave/packZip";
import { luminance } from "@/lib/newwave/theme";
import { downloadBlob } from "@/lib/zip";

export function ZipButton({ pack, ghost }: { pack: ZipPack; ghost?: boolean }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setError(null);
    setProgress(0);
    try {
      downloadBlob(await buildPackZip(pack, (p) => setProgress(Math.round(p))), zipName(pack));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  };
  return (
    <>
      <button type="button" className={`${ghost ? "m-knapp-tyst" : "m-knapp"} justify-center`} disabled={progress !== null} onClick={run}>
        {progress !== null ? `Packar zip-filen… ${progress} %` : "Ladda ner allt (zip)"}
      </button>
      {error ? (
        <p role="alert" className="m-fel mt-2">
          {error}
        </p>
      ) : null}
    </>
  );
}

/** Måndagsmejlet till kansliet: inget publiceras, allt kommer som en zip att lägga upp själva. `className` är avståndet ovanför. */
export function OfficeMail({ pack, agent, sentAt, className = "mt-6" }: { pack: ZipPack; agent: string; sentAt: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <section className={`m-kort overflow-hidden ${className}`}>
      <div className="flex flex-col gap-4 border-b border-[var(--m-line)] px-5 py-5 sm:flex-row sm:items-start sm:px-6">
        <dl className="grid min-w-0 flex-1 grid-cols-[72px_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2 text-[14px]">
          <dt className="m-oga-utan">Från</dt>
          <dd className="truncate">{agent} · Next Wave</dd>
          <dt className="m-oga-utan">Till</dt>
          <dd className="truncate">Kansliet, {pack.club.name}</dd>
          <dt className="m-oga-utan">Ämne</dt>
          <dd className="font-semibold [overflow-wrap:anywhere]">{officeMailSubject(pack)}</dd>
          <dt className="m-oga-utan">Skickat</dt>
          <dd className="text-[var(--m-muted)]">{sentAt}</dd>
        </dl>
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="m-knapp-tyst m-liten shrink-0 justify-center">
          <MailIcon /> Exempelmejl
        </button>
      </div>
      {open ? <MailPreview pack={pack} agent={agent} sentAt={sentAt} onClose={close} /> : null}
      <div className="px-5 py-5 sm:px-6">
        <ul className="m-dam grid gap-2 sm:grid-cols-2">
          {OFFICE_MAIL_CONTENTS.map((c) => (
            <li key={c} className="flex gap-2.5">
              <span aria-hidden className="font-bold text-[var(--m-ink)]">✓</span>
              {c}
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-col gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-3 shadow-[inset_0_0_0_1px_var(--m-line)] sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[var(--m-ink)] font-[family-name:var(--m-mono)] text-[10.5px] font-semibold tracking-[0.08em] text-[var(--m-on-ink)]">
              ZIP
            </span>
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold">{zipName(pack)}</div>
              <p className="m-dam">Bilaga</p>
            </div>
          </div>
          <ZipButton pack={pack} />
        </div>
      </div>
    </section>
  );
}

/** Mejlet som kansliet får, i en mejlvy ovanpå sidan. */
function MailPreview({ pack, agent, sentAt, onClose }: { pack: ZipPack; agent: string; sentAt: string; onClose: () => void }) {
  const [html] = useState(() => officeMailHtml(pack, { origin: window.location.origin, agent, sentAt }));
  const [height, setHeight] = useState(1600);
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
  const subject = officeMailSubject(pack);
  const badge = { background: pack.club.colors.primary, color: luminance(pack.club.colors.primary) > 0.4 ? "#111" : "#FFF" };
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={subject} onClick={onClose}>
      <div className="nw-pop flex max-h-[94vh] w-full max-w-[760px] flex-col overflow-hidden rounded-t-[24px] bg-[var(--m-surface)] shadow-[0_40px_120px_-30px_var(--m-djup)] sm:max-h-[92vh] sm:rounded-[24px]" onClick={(e) => e.stopPropagation()}>
        <header className="border-b border-[var(--m-line)] px-4 pb-4 pt-5 sm:px-6">
          <div className="flex items-start gap-3">
            <h2 className="min-w-0 flex-1 text-[19px] font-extrabold leading-tight tracking-[-0.03em] sm:text-[22px]">{subject}</h2>
            <button ref={close} type="button" onClick={onClose} aria-label="Stäng" className="m-rund m-kryss">
              <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 fill-none stroke-current" strokeWidth="2.2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[13px] font-semibold" style={badge}>
              {agent.charAt(0)}
            </span>
            <div className="min-w-0 flex-1 text-[13px] leading-tight">
              <div className="truncate">
                <span className="font-semibold">{agent}</span> <span className="text-[var(--m-muted)]">· Next Wave</span>
              </div>
              <div className="mt-0.5 truncate text-[var(--m-muted)]">Till: Kansliet, {pack.club.name}</div>
            </div>
            <p className="hidden shrink-0 text-[12.5px] text-[var(--m-muted)] sm:block">{sentAt}</p>
          </div>
          <p className="mt-3 inline-flex max-w-full items-center gap-2 rounded-full bg-[var(--m-tint)] py-1 pl-1 pr-3 text-[12.5px]">
            <span aria-hidden className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold" style={badge}>
              ZIP
            </span>
            <span className="truncate">{zipName(pack)}</span>
          </p>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#EEEDE9]">
          <iframe
            title={subject}
            srcDoc={html}
            sandbox="allow-same-origin"
            className="block w-full border-0"
            style={{ height }}
            onLoad={(e) => {
              const doc = e.currentTarget.contentDocument;
              if (doc) setHeight(doc.documentElement.scrollHeight);
            }}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 shrink-0 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}
