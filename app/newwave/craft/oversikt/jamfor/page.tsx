import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Andring, Flikar, flikens, kr, OVERSIKT, Pil, st, tal } from "@/components/oversikt/delar";
import { Diagram, type Serie } from "@/components/oversikt/Diagram";
import { FilterRuta } from "@/components/oversikt/Filter";
import { Urval } from "@/components/oversikt/Urval";
import { type Dashboard, dashboard, type DashFilter, forePeriod, type Tal } from "@/lib/oversikt/dashboard";
import { type Fraga, MAX_JAMFOR } from "@/lib/oversikt/filter";
import { periodText, sammaPeriodIfjol } from "@/lib/oversikt/period";
import { en, oversiktssida } from "@/lib/oversikt/sida";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Jämför · Next Wave" };

const SIDA = flikens("jamfor");
const VYER = { klubbar: "Klubbar", perioder: "Perioder", bolag: "Bolag" } as const;
type Vy = keyof typeof VYER;
const MATT = { forsaljning: "Försäljning", antal: "Sålda artiklar", ordrar: "Ordrar" } as const;
type Matt = keyof typeof MATT;
const ENHET = { forsaljning: "kr", antal: "st", ordrar: "ordrar" } as const;

type Kolumn = { id: string; namn: string; href?: string; d: Dashboard; belopp: boolean };
type Rad = { namn: string; varde: (d: Dashboard) => string; pris?: boolean; tal?: (d: Dashboard) => number | null; fore?: (d: Dashboard) => number | null };
const RADER: Rad[] = [
  { namn: "Försäljning exkl. moms", pris: true, varde: (d) => kr(d.nu.forsaljning ?? 0), tal: (d) => d.nu.forsaljning, fore: (d) => d.fore.forsaljning },
  { namn: "Sålda artiklar", varde: (d) => tal(d.nu.antal), tal: (d) => d.nu.antal, fore: (d) => d.fore.antal },
  { namn: "Ordrar", varde: (d) => tal(d.nu.ordrar), tal: (d) => d.nu.ordrar, fore: (d) => d.fore.ordrar },
  { namn: "Snittorder", pris: true, varde: (d) => kr(d.nu.snittorder ?? 0), tal: (d) => d.nu.snittorder, fore: (d) => d.fore.snittorder },
  { namn: "Klubbar med shop", varde: (d) => tal(d.shop.klubbar) },
  { namn: "Publicerade artiklar", varde: (d) => tal(d.shop.publicerade) },
  { namn: "Väntar på uppladdning", varde: (d) => tal(d.shop.vantar) },
  { namn: "Mest beställt", varde: (d) => (d.produkter[0]?.antal ? `${d.produkter[0].titel} (${st(d.produkter[0].antal)})` : "–") },
];

/** Jämförelsen (krav U2 13.2): klubbar bredvid varandra, perioden mot en tidigare, och bolagen för den som hör till flera. */
export default async function Jamfor({ searchParams }: { searchParams: Promise<Fraga> }) {
  const sida = await oversiktssida(searchParams, SIDA);
  const { rapport, filter, urval, med, q } = sida;
  const { bolagen, bolag } = rapport;
  const flera = bolagen.length > 1;
  const v = en(q.vy);
  const vy: Vy = v === "perioder" || (v === "bolag" && flera) ? v : "klubbar";
  const belopp = vy === "bolag" ? bolagen.some((b) => b.belopp) : bolag.belopp;
  const m = en(q.matt);
  const matt: Matt = m === "antal" || m === "ordrar" ? m : belopp ? "forsaljning" : "antal";
  const mot = en(q.mot) === "ifjol" ? "ifjol" : "innan";
  const andra = { vy: vy === "klubbar" ? undefined : vy, matt: m && m === matt ? matt : undefined, mot: mot === "ifjol" ? mot : undefined };
  const har = (a: Parameters<typeof med>[1], extra: Record<string, string | undefined>) => med(SIDA, a, { ...andra, ...extra });

  const matten = (
    <nav className="m-filter justify-self-start" aria-label="Mått">
      {(Object.keys(MATT) as Matt[]).filter((k) => belopp || k !== "forsaljning").map((k) => (
        <Link key={k} href={har({}, { matt: k })} scroll={false} aria-current={k === matt ? "page" : undefined}>
          {MATT[k]}
        </Link>
      ))}
    </nav>
  );
  const klubbar = sida.klubbar.slice(0, MAX_JAMFOR);

  return (
    <div className="m-sida">
      <Sidhuvud oga="Översikt" titel="Jämför" />
      <Flikar aktiv="jamfor" filter={filter} rapport={rapport} />
      <nav className="m-filter justify-self-start" aria-label="Vad">
        {(Object.keys(VYER) as Vy[]).filter((k) => k !== "bolag" || flera).map((k) => (
          <Link key={k} href={har({}, { vy: k === "klubbar" ? undefined : k })} aria-current={k === vy ? "page" : undefined}>
            {VYER[k]}
          </Link>
        ))}
      </nav>
      <Urval sida={SIDA} filter={filter} rapport={rapport} klubbar={vy === "klubbar" ? klubbar : sida.klubbar} artikel={sida.artikel} andra={andra} maxKlubbar={vy === "klubbar" ? MAX_JAMFOR : undefined} falt={vy === "bolag" ? ["datum", "kalla"] : ["bolag", "datum", "kalla", "klubb", "artikel"]} />
      {vy === "perioder" ? (
        <Perioder urval={urval} belopp={belopp} matt={matt} matten={matten} mot={mot} motlank={(x) => har({}, { mot: x === "ifjol" ? x : undefined })} artikel={(sku) => med(OVERSIKT, { artikel: sku })} klubb={(id) => med(`${OVERSIKT}/klubb/${id}`, { klubb: undefined })} />
      ) : vy === "bolag" ? (
        <Bredvid kolumner={await Promise.all(bolagen.slice(0, MAX_JAMFOR).map(async (b) => ({ id: b.id, namn: b.namn, belopp: b.belopp, href: med(OVERSIKT, { bolag: b.id === bolagen[0].id ? undefined : b.id, klubb: undefined, artikel: undefined }), d: await dashboard({ ...urval, bolag: b.id, belopp: b.belopp, klubbar: undefined, sku: undefined }) })))} matt={matt} matten={matten} />
      ) : klubbar.length ? (
        <Bredvid utanKlubbar kolumner={await Promise.all(klubbar.map(async (k) => ({ id: k.id, namn: k.namn, belopp, href: med(`${OVERSIKT}/klubb/${k.id}`, { klubb: undefined }), d: await dashboard({ ...urval, klubbar: [k.id] }) })))} matt={matt} matten={matten} />
      ) : (
        <Kort>
          <div className="grid justify-items-center gap-4 px-6 py-12">
            <p className="m-dam">Inga klubbar valda.</p>
            <FilterRuta knapp="Välj klubbar" titel="Välj klubbar" sida={SIDA} filter={filter} falt={["klubb"]} valdaKlubbar={[]} bolagen={bolagen} bolag={bolag.id} andra={andra} maxKlubbar={MAX_JAMFOR} />
          </div>
        </Kort>
      )}
    </div>
  );
}

/** Upp till fem klubbar eller bolag: utvecklingen i ett diagram, och nyckeltalen i en tabell med en kolumn var. */
function Bredvid({ kolumner, matt, matten, utanKlubbar }: { kolumner: Kolumn[]; matt: Matt; matten: React.ReactNode; utanKlubbar?: boolean }) {
  const forsta = kolumner[0].d;
  const rader = RADER.filter((r) => (!r.pris || kolumner.some((k) => k.belopp)) && !(utanKlubbar && r.namn === "Klubbar med shop"));
  return (
    <>
      {matten}
      <Diagram rubrik={MATT[matt]} steg={forsta.steg} enhet={ENHET[matt]} dagar={forsta.serie.map((s) => s.fran)} serier={kolumner.map((k): Serie => ({ namn: k.namn, varden: k.d.serie.map((s) => s[matt]) }))} />
      <section className="m-kort min-w-0 overflow-x-auto">
        <table className="m-tabell">
          <thead>
            <tr className="[&>th]:!h-16">
              <th />
              {kolumner.map((k, i) => (
                <th key={k.id} className="min-w-[150px] !normal-case !tracking-normal">
                  <Link href={k.href ?? "#"} className="flex items-center gap-2 font-[family-name:var(--m-sans)] text-[14.5px] font-semibold leading-[1.4] text-[var(--m-ink)] hover:underline">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: `var(--m-serie-${i + 1})` }} aria-hidden />
                    <span className="max-w-[180px] truncate">{k.namn}</span>
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rader.map((r) => (
              <tr key={r.namn}>
                <td className="whitespace-nowrap text-[var(--m-muted)]">{r.namn}</td>
                {kolumner.map((k) => (
                  <td key={k.id}>
                    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="font-semibold tabular-nums">{r.pris && !k.belopp ? "–" : r.varde(k.d)}</span>
                      {r.tal && r.fore ? <Andring kort nu={r.tal(k.d)} fore={r.fore(k.d)} /> : null}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

type Skillnad = { id: string; namn: string; href: string; nu: number; fore: number };
/** Det som ökat eller minskat mest, i kronor eller antal. */
function skillnader<T extends Tal>(nu: T[], fore: T[], id: (t: T) => string, namn: (t: T) => string, href: (id: string) => string, belopp: boolean): Skillnad[] {
  const v = (t?: Tal) => (belopp ? (t?.forsaljning ?? 0) : (t?.antal ?? 0));
  const [a, b] = [new Map(nu.map((t) => [id(t), t])), new Map(fore.map((t) => [id(t), t]))];
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((k) => ({ id: k, namn: namn((a.get(k) ?? b.get(k))!), href: href(k), nu: v(a.get(k)), fore: v(b.get(k)) }))
    .filter((x) => x.nu !== x.fore)
    .sort((x, y) => Math.abs(y.nu - y.fore) - Math.abs(x.nu - x.fore));
}

async function Perioder({ urval, belopp, matt, matten, mot, motlank, artikel, klubb }: { urval: DashFilter; belopp: boolean; matt: Matt; matten: React.ReactNode; mot: "innan" | "ifjol"; motlank: (m: "innan" | "ifjol") => string; artikel: (sku: string) => string; klubb: (id: string) => string }) {
  const andra = mot === "ifjol" ? sammaPeriodIfjol(urval.period) : forePeriod(urval.period);
  const [d, f] = await Promise.all([dashboard(urval), dashboard({ ...urval, period: andra })]);
  const namn = { nu: periodText(urval.period), fore: periodText(andra) };
  const nyckel = RADER.filter((r) => r.tal && (belopp || !r.pris));
  const visa = belopp ? kr : st;
  const lista = (rubrik: string, rader: Skillnad[]) => (
    <Kort rubrik={rubrik}>
      {rader.length ? (
        <ul>
          {rader.slice(0, 8).map((x) => (
            <li key={x.id}>
              <Link href={x.href} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{x.namn}</span>
                  <span className="m-dam block truncate">
                    {visa(x.nu)} mot {visa(x.fore)}
                  </span>
                </span>
                <span className="font-semibold tabular-nums">
                  {x.nu > x.fore ? "+" : "−"}
                  {visa(Math.abs(x.nu - x.fore))}
                </span>
                <span className="m-rund">
                  <Pil />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-tomt">Ingen skillnad.</p>
      )}
    </Kort>
  );
  return (
    <>
      <div className="m-verktyg justify-between">
        {matten}
        <nav className="m-filter" aria-label="Mot">
          <Link href={motlank("innan")} scroll={false} aria-current={mot === "innan" ? "page" : undefined}>
            Perioden innan
          </Link>
          <Link href={motlank("ifjol")} scroll={false} aria-current={mot === "ifjol" ? "page" : undefined}>
            Samma period i fjol
          </Link>
        </nav>
      </div>
      <Diagram
        rubrik={MATT[matt]}
        steg={d.steg}
        enhet={ENHET[matt]}
        dagar={d.serie.map((s) => s.fran)}
        serier={[
          { namn: namn.nu, varden: d.serie.map((s) => s[matt]) },
          { namn: namn.fore, varden: d.serie.map((_, i) => f.serie[i]?.[matt] ?? null), dagar: f.serie.map((s) => s.fran), dampad: true },
        ]}
      />
      <section className="m-kort min-w-0 overflow-x-auto">
        <table className="m-tabell">
          <thead>
            <tr>
              <th />
              <th>{namn.nu}</th>
              <th>{namn.fore}</th>
              <th>Ändring</th>
            </tr>
          </thead>
          <tbody>
            {nyckel.map((r) => (
              <tr key={r.namn}>
                <td className="whitespace-nowrap text-[var(--m-muted)]">{r.namn}</td>
                <td className="whitespace-nowrap font-semibold tabular-nums">{r.varde(d)}</td>
                <td className="whitespace-nowrap tabular-nums">{r.varde(f)}</td>
                <td>
                  <Andring kort nu={r.tal!(d)} fore={r.tal!(f)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="grid gap-[14px] lg:grid-cols-2">
        {lista("Klubbarna", skillnader(d.klubbar, f.klubbar, (k) => k.clubId, (k) => k.namn, klubb, belopp))}
        {lista("Artiklarna", skillnader(d.produkter, f.produkter, (p) => p.sku, (p) => p.titel, artikel, belopp))}
      </div>
    </>
  );
}
