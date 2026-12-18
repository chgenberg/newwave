import type { Metadata } from "next";
import { HubRam } from "@/components/newwave/HubFooter";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { PAYLOADS } from "@/lib/newwave/hub";
import { apiPayload, deliveryStats, listDeliveries } from "@/lib/newwave/hubDelivery";
import { fmtBytes, FORMATS } from "@/lib/newwave/hubFormats";
import { API_POINTS, AWS_REGION, FAQ, FLOW, LAYERS, MODULES, type Point, PRINCIPLES, PRINT_CHECKS, RUN, TECH_TITLE } from "@/lib/newwave/tech";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = { title: `${TECH_TITLE} · Next Wave` };

const PDF = "/api/v1/newwave/teknik/pdf";
const TABS = [
  { id: "integrationer", label: "Integrationer" },
  { id: "tryckfiler", label: "Tryckfiler" },
  { id: "arkitektur", label: "Arkitektur" },
  { id: "sakerhet", label: "Säkerhet" },
  { id: "fragor", label: "Frågor" },
] as const;

/** Ett avsnitt: den lilla raden och rubriken, och korten under. */
function Section({ id, kicker, title, children }: { id: string; kicker: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="grid scroll-mt-24 gap-3.5 pt-10">
      <header className="mb-2">
        <p className="m-oga">{kicker}</p>
        <h2 className="m-rubrik text-[clamp(26px,2.6vw,34px)]">{title}</h2>
      </header>
      {children}
    </section>
  );
}

const Prod = () => <span className="m-marke m-gul ml-2 align-[2px]">I produktion</span>;

/** Punkterna: som rader i ett kort, eller som kort i ett rutnät (`grid`). */
function Points({ list, grid }: { list: Point[]; grid?: string }) {
  if (grid)
    return (
      <ul className={`grid gap-3.5 ${grid}`}>
        {list.map((p) => (
          <li key={p.title} className="m-kort p-5">
            <h3 className="m-rubrik2 text-[15.5px]">
              {p.title}
              {p.prod ? <Prod /> : null}
            </h3>
            <p className="m-dam mt-1.5">{p.text}</p>
          </li>
        ))}
      </ul>
    );
  return (
    <Kort>
      <ul className="[&>li:first-child]:border-t-0">
        {list.map((p) => (
          <li key={p.title} className="m-rad gap-1 py-3.5">
            <span className="font-semibold">
              {p.title}
              {p.prod ? <Prod /> : null}
            </span>
            <span className="m-dam">{p.text}</span>
          </li>
        ))}
      </ul>
    </Kort>
  );
}

const Arrow = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-none stroke-current" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </svg>
);

/** För New Waves IT: integrationerna, tryckfilerna, arkitekturen och driften – med en riktig leverans som bevis. */
export default async function TechPage() {
  const deliveries = await listDeliveries();
  const d = [...deliveries].sort((a, b) => new Set(b.jobs.map((j) => j.method)).size - new Set(a.jobs.map((j) => j.method)).size)[0];
  const payload = d ? apiPayload(d) : null;
  const sample = payload ? { ...payload, jobs: payload.jobs.slice(0, 1).map((j) => ({ ...j, files: j.files.slice(0, 2) })) } : null;
  const stats = d ? deliveryStats(d) : null;
  const zip = d ? `/api/v1/newwave/hub/leveranser/${d.id}?zip=1` : null;

  return (
    <HubRam
      bredd={1120}
      knappar={
        <a href={PDF} download className="m-pill">
          Ladda ner PDF
        </a>
      }
    >
      <div className="m-sida">
        <Sidhuvud oga="För IT · Next Wave Commerce Hub" titel={TECH_TITLE} />

        <nav aria-label="Avsnitt" className="sticky top-2 z-20 -mx-1 overflow-x-auto px-1 py-1">
          <div className="m-filter flex-nowrap shadow-[inset_0_0_0_1px_var(--m-line),0_10px_30px_-18px_var(--m-djup)]">
            {TABS.map((t) => (
              <a key={t.id} href={`#${t.id}`} className="shrink-0">
                {t.label}
              </a>
            ))}
          </div>
        </nav>

        <Section id="integrationer" kicker="01 · Integrationer" title="Ett API in i ert system">
          <ol className="grid gap-3.5 md:grid-cols-4">
            {FLOW.map((s, i) => (
              <li key={s.title} className="m-kort m-upp p-5" style={{ "--i": i } as React.CSSProperties}>
                <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--m-ink)] text-[12px] font-bold text-[var(--m-on-ink)]">{i + 1}</span>
                <h3 className={`m-rubrik2 mt-3.5 text-[15.5px] ${s.title.startsWith("POST") ? "font-[family-name:var(--m-mono)] text-[13.5px]" : ""}`}>
                  {s.title}
                  {s.prod ? <Prod /> : null}
                </h3>
                <p className="m-dam mt-1.5">{s.text}</p>
              </li>
            ))}
          </ol>

          <div className="grid gap-3.5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <div className="grid min-w-0 content-start gap-3.5">
              <Points list={API_POINTS} />
              <Kort rubrik="Det som går till era system">
                <ul>
                  {PAYLOADS.map((p) => (
                    <li key={p.id} className="m-rad gap-1 py-3.5">
                      <span className="font-semibold">{p.label}</span>
                      <span className="m-dam">{p.description}</span>
                    </li>
                  ))}
                </ul>
              </Kort>
            </div>

            {sample && d ? (
              <div className="m-stor min-w-0 self-start p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="m-0 font-[family-name:var(--m-mono)] text-[13px]">
                    <span className="text-[var(--m-stor-dam)]">POST</span> /v1/print-jobs
                  </p>
                  <span className="m-oga-utan">Byggt av demot</span>
                </div>
                <p className="m-dam mt-2">
                  {d.club} · {d.title} · {d.jobs.length} jobb
                </p>
                <pre className="mt-4 max-h-[460px] overflow-auto rounded-[var(--m-r-sm)] bg-[var(--m-ljus-stor)] p-4 font-[family-name:var(--m-mono)] text-[11.5px] leading-relaxed text-[var(--m-stor-ink)]">{JSON.stringify(sample, null, 2)}</pre>
                <a href={`/api/v1/newwave/hub/leveranser/${d.id}`} target="_blank" rel="noreferrer" className="m-knapp-tyst mt-4 text-[var(--m-stor-ink)] shadow-[inset_0_0_0_1px_var(--m-stor-dam)] hover:bg-[var(--m-ljus-stor)]">
                  Hela API-anropet (JSON)
                </a>
              </div>
            ) : null}
          </div>
        </Section>

        <Section id="tryckfiler" kicker="02 · Tryckfiler" title="Filer som tryckeriet kör direkt">
          <Points list={PRINT_CHECKS} grid="sm:grid-cols-3" />

          <Kort rubrik="Format per metod">
            <div className="m-rad m-th hidden grid-cols-[180px_200px_minmax(0,1fr)] md:grid">
              <span>Metod</span>
              <span>Filer</span>
              <span>Regler</span>
            </div>
            <ul>
              {FORMATS.map((f) => (
                <li key={f.method} className="m-rad gap-1 py-3.5 md:grid-cols-[180px_200px_minmax(0,1fr)] md:items-start md:gap-3.5">
                  <span className="font-semibold">{f.label}</span>
                  <span className="font-[family-name:var(--m-mono)] text-[12.5px] md:pt-0.5">{f.files}</span>
                  <ul className="m-dam grid gap-0.5">
                    {f.rules.map((r) => (
                      <li key={r}>· {r}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </Kort>

          {zip && stats && d ? (
            <div className="m-kort flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <div className="min-w-0">
                <h3 className="m-rubrik2">Filpaket</h3>
                <p className="m-dam mt-1">
                  {d.club} · {d.title} · {stats.files} filer · {stats.products} produkter · {stats.methods.join(", ")} · {fmtBytes(stats.bytes)}
                </p>
              </div>
              <a href={zip} className="m-knapp shrink-0">
                Ladda ner (zip)
              </a>
            </div>
          ) : null}
        </Section>

        <Section id="arkitektur" kicker="03 · Arkitektur" title="Så är plattformen byggd">
          <div className="grid gap-3.5 lg:grid-cols-2">
            <ol className="flex flex-col items-stretch">
              {LAYERS.map((l, i) => {
                const mork = i === 1 || i === 3;
                return (
                  <li key={l.title} className="flex flex-col items-center">
                    {i ? (
                      <span className="py-1.5 text-[var(--m-muted)]">
                        <Arrow />
                      </span>
                    ) : null}
                    <div className={`w-full p-4 ${i === 1 ? "m-stor" : i === 3 ? "m-stor bg-[var(--m-bla)]" : "m-kort"}`}>
                      <h3 className={`m-rubrik2 text-[14.5px] ${mork ? "text-[var(--m-stor-ink)]" : ""}`}>{l.title}</h3>
                      <ul className="mt-2.5 flex flex-wrap gap-1.5">
                        {l.items.map((x) => (
                          <li key={x} className={`m-marke font-semibold ${mork ? "bg-[var(--m-ljus-stor)] text-[var(--m-stor-ink)]" : ""}`}>
                            {x}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className="min-w-0">
              <Points list={PRINCIPLES} />
            </div>
          </div>

          <Kort rubrik="Så är koden uppdelad" slut={<span className="m-dam">Next.js och TypeScript</span>}>
            <ul>
              {MODULES.map((m) => (
                <li key={m.path} className="m-rad min-h-[52px] gap-0.5 py-2.5 sm:grid-cols-[300px_minmax(0,1fr)] sm:gap-3.5">
                  <span className="font-[family-name:var(--m-mono)] text-[12.5px] [overflow-wrap:anywhere]">{m.path}</span>
                  <span className="m-dam">{m.text}</span>
                </li>
              ))}
            </ul>
          </Kort>
        </Section>

        <Section id="sakerhet" kicker="04 · Säkerhet och drift" title="AWS i Stockholm">
          <Kort
            rubrik="Demo i dag och produktion"
            slut={
              <span className="m-etikett">
                <span className="h-2 w-2 rounded-full bg-[var(--m-orange)]" aria-hidden />
                AWS · {AWS_REGION}
              </span>
            }
          >
            <div className="m-rad m-th hidden grid-cols-[150px_minmax(0,0.8fr)_minmax(0,1.2fr)] md:grid">
              <span>Område</span>
              <span>Demo i dag</span>
              <span>Produktion i AWS</span>
            </div>
            <ul>
              {RUN.map((r) => (
                <li key={r.area} className="m-rad gap-1 py-3.5 md:grid-cols-[150px_minmax(0,0.8fr)_minmax(0,1.2fr)] md:items-start md:gap-3.5">
                  <span className="font-semibold">{r.area}</span>
                  <span className="m-dam">
                    <span className="md:hidden">Demo: </span>
                    {r.demo}
                  </span>
                  <span className="text-[14px] font-medium">
                    <span className="font-normal text-[var(--m-muted)] md:hidden">AWS: </span>
                    {r.prod}
                  </span>
                </li>
              ))}
            </ul>
          </Kort>
        </Section>

        <Section id="fragor" kicker="05 · Frågor och svar" title="Det IT brukar fråga">
          <dl className="m-0 grid gap-3.5 md:grid-cols-2">
            {FAQ.map((f) => (
              <div key={f.q} className="m-kort p-5">
                <dt className="m-rubrik2 text-[15.5px]">{f.q}</dt>
                <dd className="m-dam m-0 mt-1.5">{f.a}</dd>
              </div>
            ))}
          </dl>
        </Section>
      </div>
    </HubRam>
  );
}
