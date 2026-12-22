/* eslint-disable @next/next/no-img-element */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { apiPayload, deliveryStats, fileUrl, getDelivery, type HubJob } from "@/lib/newwave/hubDelivery";
import { fmtBytes } from "@/lib/newwave/hubFormats";
import { fmtWhen } from "@/lib/newwave/reseller";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = { title: "Leverans till New Waves hubb" };

const ROLE: Record<HubJob["files"][number]["role"], string> = { tryck: "Tryck", separation: "Separation", maskin: "Maskin", korrektur: "Korrektur", data: "Data" };
const IMAGE = /\.(png|jpg|svg)$/;
const mm = (v: number) => new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 1 }).format(v);

function Job({ j, n }: { j: HubJob; n: number }) {
  const thumbs = j.files.filter((f) => f.role === "separation" && f.format === "PNG");
  return (
    <Kort
      rubrik={
        <span className="block min-w-0">
          <span className="m-oga-utan block">
            Jobb {n} · {j.methodLabel} → {j.receiver}
          </span>
          <span className="mt-1.5 block [overflow-wrap:anywhere]">
            {j.product}
            {j.position > 1 ? ` · tryck ${j.position}` : ""}
          </span>
          <span className="m-dam mt-0.5 block font-normal tracking-normal">
            {j.placement} · {mm(j.sizeMm[0] / 10)} × {mm(j.sizeMm[1] / 10)} cm
          </span>
        </span>
      }
      slut={<span className="m-etikett shrink-0 self-start">{j.sku}</span>}
    >
      <div className="grid gap-6 border-t border-[var(--m-line)] p-6 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="min-w-0">
          <a href={fileUrl(j.key, j.preview)} target="_blank" rel="noreferrer" className={`m-bild w-full p-2 shadow-[inset_0_0_0_1px_var(--m-line)] ${j.method === "stickning" ? "" : "aspect-square"}`}>
            <img src={fileUrl(j.key, j.preview)} alt={`Korrektur ${j.product}`} loading="lazy" />
          </a>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="m-bild grid-rows-1 h-16 w-16 p-1 shadow-[inset_0_0_0_1px_var(--m-line)]">
              <img src={j.mockup} alt={`${j.product} med trycket`} loading="lazy" />
            </span>
            {thumbs.map((f) => (
              <a key={f.name} href={fileUrl(j.key, f.name)} target="_blank" rel="noreferrer" title={f.label} className="m-bild grid-rows-1 h-16 w-16 p-1 shadow-[inset_0_0_0_1px_var(--m-line)]">
                <img src={fileUrl(j.key, f.name)} alt={f.label} loading="lazy" />
              </a>
            ))}
          </div>
        </div>

        <div className="min-w-0">
          <dl className="m-uppgifter [&>div:first-child]:border-t-0 [&>div:first-child]:pt-0">
            {j.facts.map((f) => (
              <div key={f.label}>
                <dt>{f.label}</dt>
                <dd className="text-[14px]">{f.value}</dd>
              </div>
            ))}
          </dl>

          {j.inks.length ? (
            <ul className="mt-4 grid gap-2 border-t border-[var(--m-line)] pt-4">
              {j.inks.map((c, i) => (
                <li key={`${c.hex}-${i}`} className="flex items-center gap-2.5 text-[13.5px]">
                  <span className="h-5 w-5 shrink-0 rounded-md shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: c.hex }} aria-hidden />
                  <span className="font-semibold">{c.pantone}</span>
                  <span className="m-dam min-w-0 truncate">
                    {c.name} · {c.hex}
                    {c.detail ? ` · ${c.detail}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {j.notes.length ? (
            <ul className="m-dam mt-4 grid gap-1 border-t border-[var(--m-line)] pt-4 text-[13px]">
              {j.notes.map((t) => (
                <li key={t}>· {t}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>

      <div className="m-rad m-th hidden sm:grid sm:grid-cols-[156px_minmax(0,1fr)_auto]">
        <span>Format</span>
        <span>Fil</span>
        <span />
      </div>
      <ul>
        {j.files.map((f) => (
          <li key={f.name} className="m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-1.5 py-3 sm:grid-cols-[156px_minmax(0,1fr)_auto]">
            <span className="m-etikett justify-self-start whitespace-nowrap">
              {f.format} · {ROLE[f.role]}
            </span>
            <span className="col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
              <span className="block truncate font-mono text-[12.5px]">{f.name}</span>
              <span className="m-dam block truncate text-[12.5px]">
                {f.spec} · {fmtBytes(f.bytes)}
              </span>
            </span>
            <span className="col-start-2 row-start-1 flex items-center gap-3 justify-self-end sm:col-start-3">
              {IMAGE.test(f.name) || f.format === "TXT" || f.format === "CSV" ? (
                <a href={fileUrl(j.key, f.name)} target="_blank" rel="noreferrer" className="m-lank">
                  Öppna
                </a>
              ) : null}
              <a href={`${fileUrl(j.key, f.name)}?dl=1`} download={f.name} className="m-knapp-tyst m-liten">
                Ladda ner
              </a>
            </span>
          </li>
        ))}
      </ul>
    </Kort>
  );
}

export default async function DeliveryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await getDelivery(id);
  if (!d) notFound();
  const s = deliveryStats(d);
  const payload = apiPayload(d);
  const sample = { ...payload, jobs: payload.jobs.slice(0, 1) };
  const mottagare = [...new Set(d.jobs.map((j) => j.receiver.toLowerCase()))].join(", ");

  return (
    <div className="m-sida">
      <Sidhuvud oga="Tryckfiler" titel={<span className="[overflow-wrap:anywhere]">{d.title}</span>}>
        <Ruta knapp={{ label: "API-anropet", className: "m-knapp-tyst" }} titel="API-anropet" bred>
          <p className="font-mono text-[13.5px]">
            <span className="text-[var(--m-muted)]">POST</span> /v1/print-jobs
          </p>
          <p className="m-dam mt-1">Byggt av demot · skickas i produktion</p>
          <dl className="m-uppgifter mt-5">
            <div>
              <dt>Jobb</dt>
              <dd>{d.jobs.length} · fil-URL och SHA-256 per fil</dd>
            </div>
          </dl>
          <a href={`/api/v1/newwave/hub/leveranser/${d.id}`} target="_blank" rel="noreferrer" className="m-knapp-tyst m-liten mt-4">
            Hela API-anropet
          </a>
          <p className="m-oga-utan mt-6">Första jobbet i anropet</p>
          <pre className="mt-3 max-h-[420px] overflow-auto rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 font-mono text-[11.5px] leading-relaxed shadow-[inset_0_0_0_1px_var(--m-line)]">{JSON.stringify(sample, null, 2)}</pre>
        </Ruta>
        <a href={`/api/v1/newwave/hub/leveranser/${d.id}?zip=1`} className="m-knapp">
          Ladda ner allt (zip)
        </a>
      </Sidhuvud>

      <section className="m-kort px-6 py-2">
        <dl className="m-uppgifter [&>div:first-child]:border-t-0">
          <div>
            <dt>Klubb</dt>
            <dd>
              {d.club} · {d.occasion}
              {d.from ? ` · från ${d.from}` : ""}
            </dd>
          </div>
          <div>
            <dt>Godkänd av kansliet</dt>
            <dd>{fmtWhen(d.approvedAt)}</dd>
          </div>
          <div>
            <dt>Produktionsfiler</dt>
            <dd>
              {s.files} filer för {s.products} produkter · {fmtBytes(s.bytes)}
            </dd>
          </div>
          <div>
            <dt>Mottagare</dt>
            <dd>{mottagare}</dd>
          </div>
        </dl>
      </section>

      {d.jobs.map((j, i) => (
        <Job key={`${j.key}-${i}`} j={j} n={i + 1} />
      ))}
    </div>
  );
}
