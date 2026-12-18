import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { HubRam } from "@/components/newwave/HubFooter";
import { LoginScreen } from "@/components/newwave/LoginScreen";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { ADMIN_COOKIE, isAdmin, STATS_PATH } from "@/lib/access";
import { type Place, type Visitor, visitReport } from "@/lib/visits";

export const metadata: Metadata = { title: "Besök · Next Wave Production", robots: { index: false } };

const when = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const at = (iso: string) => when.format(new Date(iso));

function duration(sec: number) {
  const s = Math.round(sec);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

const LOC = /^-?\d{1,3}\.\d+,-?\d{1,3}\.\d+$/;
const placeText = (p?: Place) => (p ? [p.city, p.region, p.country].filter(Boolean).join(", ") || "Okänd plats" : "Platsen slås upp…");

export default async function StatsPage() {
  const admin = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!process.env.ADMIN_PASSWORD) notFound();
  if (!(await isAdmin(admin))) {
    return <LoginScreen title="Besök" label="Intern" next={STATS_PATH} scope="admin" />;
  }

  const { visitors, totals } = await visitReport();
  const tiles = [
    ["Besökare", totals.visitors],
    ["Loggade in", totals.loggedIn],
    ["Besök", totals.sessions],
    ["Aktiv tid totalt", duration(totals.sec)],
    ["Startade filmen", totals.film],
    ["Fel lösenord", totals.fails],
  ] as const;

  return (
    <HubRam bredd={1100}>
      <div className="m-sida">
        <Sidhuvud oga="Intern" titel="Besök">
          <a href={STATS_PATH} className="m-knapp-tyst">
            Uppdatera
          </a>
        </Sidhuvud>

        <dl className="m-0 grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
          {tiles.map(([label, value], i) => (
            <div key={label} className="m-kort m-upp grid content-between gap-3 p-5" style={{ "--i": i } as React.CSSProperties}>
              <dt className="m-oga-utan">{label}</dt>
              <dd className="m-tal m-0 text-[28px]">{value}</dd>
            </div>
          ))}
        </dl>

        {visitors.length ? (
          <ul className="grid gap-3.5">
            {visitors.map((v) => (
              <VisitorCard key={v.vid} v={v} />
            ))}
          </ul>
        ) : (
          <div className="m-kort">
            <p className="m-tomt border-t-0">Inga besök än.</p>
          </div>
        )}
      </div>
    </HubRam>
  );
}

function VisitorCard({ v }: { v: Visitor }) {
  const main = v.ips.at(-1);
  const status = v.logins ? "Loggade in" : v.fails ? `Kom inte in · ${v.fails} fel lösenord` : "Bara inloggningssidan";
  const tone = v.logins ? "m-gron" : v.fails ? "m-rod" : "m-gra";
  return (
    <li className="m-kort p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-rubrik2">{placeText(main?.place)}</h2>
          <span className="m-dam mt-0.5 block">{main?.place?.org ?? "Okänt nätverk"}</span>
        </div>
        <span className="m-dam text-right">
          Senast {at(v.last)}
          <br />
          Första gången {at(v.first)}
        </span>
      </div>

      <div className="mt-3.5 flex flex-wrap gap-2">
        <span className={`m-marke ${tone}`}>{status}</span>
        <span className="m-marke">{v.device}</span>
        {v.ips.map((i) => (
          <span key={i.ip} className="m-etikett h-6 py-0">
            {i.ip}
          </span>
        ))}
      </div>

      <dl className="m-0 mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Fact label="Besök" value={v.sessions.length} />
        <Fact label="Aktiv tid" value={duration(v.sec)} />
        <Fact label="Sidvisningar" value={v.views} />
        <Fact label="Filmen" value={v.film ? `${v.film} %` : "Inte startad"} />
      </dl>

      <details className="group mt-4 border-t border-[var(--m-line)] pt-3">
        <summary className="m-lank cursor-pointer text-[var(--m-muted)] hover:text-[var(--m-ink)]">Besöken och detaljer</summary>
        {v.sessions.length ? (
          <ol className="mt-3 grid gap-2">
            {v.sessions.map((s) => (
              <li key={s.sid} className="rounded-[var(--m-r-sm)] bg-[var(--m-hov)] p-3 text-[13.5px]">
                <span className="block font-semibold">
                  {at(s.start)} · {duration(s.sec)} aktiv{s.film ? ` · filmen ${s.film} %` : ""}
                </span>
                <span className="mt-1 block break-words font-[family-name:var(--m-mono)] text-[12px] text-[var(--m-muted)]">{s.pages.join("  →  ") || "Inga sidvisningar"}</span>
              </li>
            ))}
          </ol>
        ) : null}
        <dl className="m-0 mt-3 grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
          {v.ips.map((i) => (
            <Detail key={i.ip} label={i.ip} value={[placeText(i.place), i.place?.org, i.place?.hostname].filter(Boolean).join(" · ")} href={i.place?.loc && LOC.test(i.place.loc) ? `https://www.google.com/maps?q=${i.place.loc}` : undefined} />
          ))}
          <Detail label="Språk" value={v.lang} />
          <Detail label="Skärm" value={v.screen} />
          <Detail label="Tidszon" value={v.tz} />
          <Detail label="Kom från" value={v.ref} />
          <Detail label="Webbläsare" value={v.ua} />
          <Detail label="Besökar-id" value={v.vid} />
        </dl>
      </details>
    </li>
  );
}

function Fact({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="m-oga-utan">{label}</dt>
      <dd className="m-0 mt-1 font-semibold">{value}</dd>
    </div>
  );
}

function Detail({ label, value, href }: { label: string; value?: string; href?: string }) {
  if (!value) return null;
  return (
    <div className="flex min-w-0 gap-2">
      <dt className="shrink-0 font-[family-name:var(--m-mono)] text-[var(--m-muted)]">{label}</dt>
      <dd className="m-0 min-w-0 break-words">
        {href ? (
          <a href={href} target="_blank" rel="noreferrer" className="underline decoration-[var(--m-line-2)] underline-offset-2 hover:decoration-current">
            {value}
          </a>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}
