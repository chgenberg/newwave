import { HubRam } from "@/components/newwave/HubFooter";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { personligText } from "@/lib/namn/regler";
import { customerRemoved } from "@/lib/poc/privacy";
import type { JobStatus, Producer } from "@/lib/poc/types";
import { leaveQueue } from "./actions";
import { CopyText } from "./CopyText";
import { addressLines, isCancelled, type QueueJob, type QueueView } from "./data";
import { JobActions } from "./JobActions";
import { JOB_LABEL } from "./steps";

/**
 * Stickeriets eller tryckeriets kö (mallen, som "Inköp och tryckfiler" i Merchins dashboard): jobben som rader i ett
 * kort, att göra överst, sedan avbrutna och skickade. Raden öppnar jobbet i rutan från höger, med filerna att ladda ner,
 * leveransen och knapparna för nästa steg.
 */

const TONE: Record<JobStatus | "avbruten", string> = {
  ny: "m-orange",
  accepterad: "m-lila",
  "i produktion": "m-bla",
  skickad: "m-gron",
  fel: "m-rod",
  avbruten: "m-gra",
};

/** Hur länge sedan jobbet kom in: "nyss", "12 min", "3 h", "2 dagar". */
function age(iso: string, now: number) {
  const m = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (m < 1) return "nyss";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? "dag" : "dagar"}`;
}

const stamp = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

const Label = ({ children }: { children: React.ReactNode }) => <p className="m-oga-utan mb-2">{children}</p>;

const Pil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

const Ned = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 4v12M6 11l6 6 6-6M5 20h14" />
  </svg>
);

/** Vart paketet ska: leveranssättet och mottagaren, med knappar för att kopiera adressen och skriva ut fraktsedeln. */
function Delivery({ job, producer }: { job: QueueJob; producer: Producer }) {
  const c = job.customer;
  // Kunduppgifterna tas bort när ordern varit klar en tid (lib/poc/privacy.ts); då finns ingen mottagare att visa.
  if (customerRemoved(c))
    return (
      <div className="min-w-0">
        <Label>Leverans{job.order.shipping ? ` · ${job.order.shipping.label}` : ""}</Label>
        <p className="m-dam m-0">Kunduppgifterna är borttagna.</p>
      </div>
    );
  const lines = addressLines(job);
  const hasAddress = lines.length > 1;
  const copy = [...lines, c.phone, c.email].filter(Boolean).join("\n");
  return (
    <div className="min-w-0">
      <Label>Leverans{job.order.shipping ? ` · ${job.order.shipping.label}` : ""}</Label>
      <address className="not-italic leading-snug">
        {lines.map((l, i) => (
          <span key={i} className={`block ${i === 0 ? "font-semibold" : ""}`}>
            {l}
          </span>
        ))}
        {!hasAddress ? <span className="m-dam block">{job.order.shipping?.method === "butik" ? "Hämtas i butik – ingen hemadress." : "Ingen adress i ordern."}</span> : null}
        <span className="m-dam mt-1 block">
          {c.phone ? (
            <>
              <a href={`tel:${c.phone.replace(/\s/g, "")}`} className="hover:text-[var(--m-ink)] hover:underline">
                {c.phone}
              </a>
              {" · "}
            </>
          ) : null}
          <a href={`mailto:${c.email}`} className="break-all hover:text-[var(--m-ink)] hover:underline">
            {c.email}
          </a>
        </span>
      </address>
      <div className="mt-3 flex flex-wrap gap-2">
        {hasAddress ? <CopyText text={copy} /> : null}
        <a href={`/producent/${producer}/fraktsedel/${encodeURIComponent(job.id)}`} target="_blank" rel="noopener" className="m-knapp-tyst m-liten">
          Fraktsedel ↗
        </a>
      </div>
    </div>
  );
}

/** Filerna att ladda ner, en rad per fil. */
function Files({ job, producer }: { job: QueueJob; producer: Producer }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-3">
        <Label>Filer</Label>
        {job.files.length > 2 ? (
          <a href={`/producent/${producer}/filer/${encodeURIComponent(job.id)}`} download className="m-lank mb-2 text-[14px]">
            Hämta alla
          </a>
        ) : null}
      </div>
      {job.files.length ? (
        <ul className="m-kort m-lista">
          {job.files.map((f, i) => (
            <li key={f.name}>
              <a
                href={`/producent/${producer}/filer/${encodeURIComponent(job.id)}/${encodeURIComponent(f.name)}`}
                download={f.name}
                title={f.name}
                className={`m-rad m-rad-klick min-h-[52px] grid-cols-[minmax(0,1fr)_36px] py-2 pl-4 pr-2.5 ${i ? "" : "border-t-0"}`}
              >
                <span className="min-w-0 text-[14px] font-semibold [overflow-wrap:anywhere]">{f.label}</span>
                <span className="m-rund">
                  <Ned />
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-dam m-0">{customerRemoved(job.customer) ? "Borttagna med kundens uppgifter." : "Tas fram – uppdatera om en stund."}</p>
      )}
    </div>
  );
}

/** Jobbet i rutan: raderna, filerna, leveransen och nästa steg. */
function JobDetail({ job, producer, now }: { job: QueueJob; producer: Producer; now: number }) {
  const units = job.lines.reduce((n, l) => n + l.qty, 0);
  const cancelled = isCancelled(job);
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`m-marke ${TONE[cancelled ? "avbruten" : job.status]}`}>{cancelled ? "Avbruten" : JOB_LABEL[job.status]}</span>
        <span className="m-dam" title={`Inkommet ${stamp.format(new Date(job.createdAt))}`}>
          {job.clubName} · {units} st{job.order.erpRef ? ` · Craft ${job.order.erpRef}` : ""} · {age(job.createdAt, now)}
        </span>
      </div>

      {cancelled ? (
        <p role="alert" className="m-0 rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-4 py-3 text-[14px] text-[var(--m-danger)]">
          <span className="font-bold">Ordern är avbruten – tillverka inte.</span>
          {job.order.cancelReason ? ` Orsak: ${job.order.cancelReason}` : ""}
        </p>
      ) : null}

      <div className="m-kort m-lista">
        <table className="m-tabell">
          <thead>
            <tr>
              <th className="w-16">Antal</th>
              <th>Artikel</th>
              <th className="w-24">Storlek</th>
            </tr>
          </thead>
          <tbody>
            {job.lines.map((l) => (
              <tr key={l.id} className={cancelled ? "text-[var(--m-muted)] line-through" : ""}>
                <td className="m-num h-auto! py-3! font-bold">{l.qty}</td>
                <td className="h-auto! py-3!">
                  {l.title}
                  {l.personlig ? <span className="block font-bold">{personligText(l.personlig)}</span> : null}
                  <span className="block font-[family-name:var(--m-mono)] text-[12px] text-[var(--m-muted)]">{l.sku}</span>
                </td>
                <td className="h-auto! py-3!">{l.size ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {cancelled ? null : (
        <>
          <Files job={job} producer={producer} />
          <Delivery job={job} producer={producer} />
          {job.note ? (
            job.status === "fel" ? (
              <p role="alert" className="m-0 rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-4 py-3 text-[14px] text-[var(--m-danger)]">
                <span className="font-bold">Problem:</span> {job.note}
                <span className="ml-2 text-[12.5px]">{stamp.format(new Date(job.updatedAt))}</span>
              </p>
            ) : (
              <p className="m-dam m-0">
                <span className="font-semibold text-[var(--m-ink)]">Senaste anteckning:</span> {job.note}
              </p>
            )
          ) : null}
          {job.status === "skickad" ? (
            <p className="m-dam m-0">
              Skickad {stamp.format(new Date(job.updatedAt))}
              {job.tracking ? (
                <>
                  {" "}
                  · spårningsnummer <span className="font-[family-name:var(--m-mono)] text-[var(--m-ink)]">{job.tracking}</span>
                </>
              ) : null}
            </p>
          ) : (
            <div className="border-t border-[var(--m-line)] pt-5">
              <JobActions key={job.status} producer={producer} jobId={job.id} status={job.status} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

const KOLUMNER = "sm:grid-cols-[120px_minmax(0,1fr)_64px_130px_80px_36px]";

/** En rad i kön; raden öppnar jobbet. */
function JobRow({ job, producer, now }: { job: QueueJob; producer: Producer; now: number }) {
  const units = job.lines.reduce((n, l) => n + l.qty, 0);
  const cancelled = isCancelled(job);
  const tone = cancelled ? "avbruten" : job.status;
  return (
    <li id={job.orderNumber} className="scroll-mt-24 target:[&>button]:bg-[var(--m-hov)]">
      <Ruta
        bred
        titel={job.orderNumber}
        knapp={{
          className: `m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] gap-y-1.5 py-3 ${KOLUMNER} ${job.status === "fel" && !cancelled ? "shadow-[inset_3px_0_0_var(--m-danger)]" : ""}`,
          aria: `Öppna ${job.orderNumber}`,
          label: (
            <>
              <span className="col-start-1 row-start-1 font-[family-name:var(--m-mono)] text-[14px] font-semibold">{job.orderNumber}</span>
              <span className="col-start-1 row-start-2 flex min-w-0 items-center gap-2 sm:contents">
                <span className="min-w-0 truncate font-semibold sm:col-start-2 sm:row-start-1">{job.clubName}</span>
                <span className={`m-marke shrink-0 sm:col-start-4 sm:row-start-1 ${TONE[tone]}`}>{cancelled ? "Avbruten" : JOB_LABEL[job.status]}</span>
              </span>
              <span className="m-num m-dam hidden sm:col-start-3 sm:row-start-1 sm:block">{units} st</span>
              <span className="m-dam hidden sm:col-start-5 sm:row-start-1 sm:block" title={`Inkommet ${stamp.format(new Date(job.createdAt))}`}>
                {age(job.createdAt, now)}
              </span>
              <span className="m-rund col-start-2 row-start-1 justify-self-end sm:col-start-6">
                <Pil />
              </span>
            </>
          ),
        }}
      >
        <JobDetail job={job} producer={producer} now={now} />
      </Ruta>
    </li>
  );
}

function Rubrikrad() {
  return (
    <div className={`m-rad m-th hidden sm:grid ${KOLUMNER}`}>
      <span>Order</span>
      <span>Klubb</span>
      <span>Antal</span>
      <span>Status</span>
      <span>Inkommet</span>
      <span />
    </div>
  );
}

function Section({ title, jobs, producer, now }: { title: string; jobs: QueueJob[]; producer: Producer; now: number }) {
  if (!jobs.length) return null;
  return (
    <Kort rubrik={title} slut={<span className="m-dam m-num">{jobs.length}</span>}>
      <Rubrikrad />
      <ul>
        {jobs.map((j) => (
          <JobRow key={j.id} job={j} producer={producer} now={now} />
        ))}
      </ul>
    </Kort>
  );
}

export function Queue({ producer, name, queue, now }: { producer: Producer; name: string; queue: QueueView; now: number }) {
  const { todo, cancelled, done } = queue;
  const problems = todo.filter((j) => j.status === "fel").length;
  return (
    <HubRam
      hem={null}
      fot={false}
      bredd={1080}
      knappar={
        <form action={leaveQueue}>
          <input type="hidden" name="producer" value={producer} />
          <button type="submit" className="m-knapp-tyst m-liten">
            Logga ut
          </button>
        </form>
      }
    >
      <div className="m-sida">
        <Sidhuvud oga="Produktionskö" titel={name}>
          <a href={`/producent/${producer}`} className="m-knapp-tyst">
            Uppdatera
          </a>
        </Sidhuvud>

        <Kort
          rubrik="Att göra"
          slut={
            <span className="flex items-center gap-2">
              {problems ? <span className="m-marke m-rod">{problems} med problem</span> : null}
              <span className="m-antal">{todo.length}</span>
            </span>
          }
        >
          {todo.length ? (
            <>
              <Rubrikrad />
              <ul>
                {todo.map((j) => (
                  <JobRow key={j.id} job={j} producer={producer} now={now} />
                ))}
              </ul>
            </>
          ) : (
            <p className="m-tomt">Inga jobb i kön just nu.</p>
          )}
        </Kort>

        <Section title="Avbrutna" jobs={cancelled} producer={producer} now={now} />
        <Section title="Skickade" jobs={done} producer={producer} now={now} />
      </div>
    </HubRam>
  );
}
