import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Andring, belopp as beloppet, kr, Pil, st, tal, Talkort } from "@/components/oversikt/delar";
import { Diagram } from "@/components/oversikt/Diagram";
import { antalRader, PER_SIDA, VisaFler } from "@/components/oversikt/Lista";
import { Urval } from "@/components/oversikt/Urval";
import { insynFor, iPortalen } from "@/lib/b2b/insyn";
import { far } from "@/lib/konto/atkomst";
import { inloggad, INGEN_BEHORIGHET } from "@/lib/konto/session";
import { dashboard, klubbnamn } from "@/lib/oversikt/dashboard";
import { adress, type Fraga, filterFraga, lasFilter } from "@/lib/oversikt/filter";
import { klubbrader, sorteraKlubbar } from "@/lib/oversikt/klubbar";
import { narKlubben, portalurval, serForsaljning } from "@/lib/oversikt/portal";
import { en } from "@/lib/oversikt/sida";
import { harSiffror } from "@/lib/oversikt/sok";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Försäljning · Next Wave" };

const SIDA = "/portal/forsaljning";

/** Försäljningen i portalen (krav U2 13.4): säljarens klubbar, eller klubbens egen. Samma siffror som i översikten. */
export default async function PortalForsaljning({ searchParams }: { searchParams: Promise<Fraga> }) {
  const q = await searchParams;
  const { period, fran, till, klubbar: [klubb] } = lasFilter(q);
  const filter = { period, fran, till, klubbar: klubb ? [klubb] : [] };
  const v = await iPortalen(adress(SIDA, filterFraga(filter)));
  if (!serForsaljning(v)) redirect(`${INGEN_BEHORIGHET}?behov=rapporter`);
  const insyn = await insynFor(v);
  if (klubb && !narKlubben(insyn, klubb)) notFound();
  const urval = portalurval(v, insyn, filter, klubb);
  const [d, inne, namn] = await Promise.all([dashboard(urval), inloggad(), klubb ? klubbnamn([klubb], v.companyId) : null]);
  if (klubb && !insyn && !namn!.has(klubb) && !(await harSiffror(v.companyId, klubb))) notFound();
  const klubbar = klubb ? [] : sorteraKlubbar(await klubbrader(urval, d), "forsaljning");
  const belopp = urval.belopp !== false;
  const matt = belopp ? "forsaljning" : "antal";
  const med = (a: Parameters<typeof filterFraga>[1], extra: Record<string, string> = {}, sida = SIDA) => {
    const u = filterFraga(filter, a);
    for (const [k, x] of Object.entries(extra)) u.set(k, x);
    return adress(sida, u);
  };
  const ett = { id: v.companyId, namn: inne?.company?.name ?? "", belopp };
  const [visaK, visaA] = [antalRader(en(q.klubbar)), antalRader(en(q.artiklar))];
  const salda = d.produkter.filter((p) => p.antal);
  // Klubben och partnern har ingen nytta av vad som är på väg till New Wave.
  const visaVantar = !insyn || insyn.roll === "saljare";
  return (
    <div className="m-sida">
      <Sidhuvud
        oga={
          klubb ? (
            <Link href={med({ klubb: undefined })} className="hover:text-[var(--m-ink)]">
              Försäljning
            </Link>
          ) : (
            ett.namn
          )
        }
        titel={klubb ? (namn!.get(klubb) ?? klubb) : "Försäljning"}
      >
        <a href={med({}, {}, "/api/v1/b2b/forsaljning/excel")} download className="m-knapp-tyst">
          Excel
        </a>
      </Sidhuvud>
      <Urval sida={SIDA} filter={filter} rapport={{ bolag: ett, bolagen: [ett], eget: true }} klubbar={[]} falt={["datum"]} utanKategori />

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
        {belopp ? <Talkort i={0} namn="Försäljning" varde={kr(d.nu.forsaljning ?? 0)} nu={d.nu.forsaljning} fore={d.fore.forsaljning} under={d.nu.utanPris ? <p className="m-dam">{st(d.nu.utanPris)} utan pris</p> : null} /> : null}
        <Talkort i={1} namn="Sålda artiklar" varde={tal(d.nu.antal)} nu={d.nu.antal} fore={d.fore.antal} />
        <Talkort i={2} namn="Ordrar" varde={tal(d.nu.ordrar)} nu={d.nu.ordrar} fore={d.fore.ordrar} />
        <Talkort i={3} namn="Publicerade artiklar" varde={tal(d.shop.publicerade)} under={visaVantar && d.shop.vantar ? <p className="m-dam">{tal(d.shop.vantar)} väntar på uppladdning</p> : null} />
      </div>

      <Diagram
        rubrik={belopp ? "Försäljning exkl. moms" : "Sålda artiklar"}
        steg={d.steg}
        enhet={belopp ? "kr" : "st"}
        dagar={d.serie.map((s) => s.fran)}
        serier={[
          { namn: "Perioden", varden: d.serie.map((s) => s[matt]) },
          { namn: "Perioden innan", varden: d.serie.map((_, i) => d.serieFore[i]?.[matt] ?? null), dagar: d.serieFore.map((s) => s.fran), dampad: true },
        ]}
      />

      <div className={`grid gap-[14px] ${klubbar.length > 1 ? "lg:grid-cols-2" : ""}`}>
        {klubbar.length > 1 ? (
          <Kort rubrik="Klubbar" slut={<span className="m-antal">{tal(klubbar.length)}</span>}>
            <ul>
              {klubbar.slice(0, visaK).map((k) => (
                <li key={k.clubId}>
                  <Link href={med({ klubb: k.clubId })} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{k.namn}</span>
                      <span className="m-dam block truncate">
                        {tal(k.ordrar)} {k.ordrar === 1 ? "order" : "ordrar"} · {st(k.antal)}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 font-semibold tabular-nums">
                      <Andring kort nu={k[matt]} fore={k.fore[matt]} />
                      {belopp ? beloppet(k) : st(k.antal)}
                    </span>
                    <span className="m-rund">
                      <Pil />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <Fler kvar={klubbar.length - visaK} href={med({}, { klubbar: String(visaK + PER_SIDA), artiklar: String(visaA) })} />
          </Kort>
        ) : null}
        <Kort rubrik="Mest beställt">
          {salda.length ? (
            <>
              <ul>
                {salda.slice(0, visaA).map((p) => (
                    <li key={p.sku} className="m-rad grid-cols-[minmax(0,1fr)_auto]">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{p.titel}</span>
                        <span className="m-dam block truncate">{p.sku}</span>
                      </span>
                      <span className="grid justify-items-end">
                        <span className="flex items-center gap-2 font-semibold tabular-nums">
                          <Andring kort nu={p.antal} fore={p.fore.antal} />
                          {st(p.antal)}
                        </span>
                        {belopp ? <span className="m-dam tabular-nums">{beloppet(p)}</span> : null}
                      </span>
                    </li>
                  ))}
              </ul>
              <Fler kvar={salda.length - visaA} href={med({}, { klubbar: String(visaK), artiklar: String(visaA + PER_SIDA) })} />
            </>
          ) : (
            <p className="m-tomt">Inget beställt under perioden.</p>
          )}
        </Kort>
      </div>
    </div>
  );
}

const Fler = (p: { kvar: number; href: string }) => (p.kvar > 0 ? (
    <div className="grid border-t border-[var(--m-line)] py-4">
      <VisaFler {...p} />
    </div>
  ) : null);
