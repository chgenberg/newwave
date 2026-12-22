import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Andring, belopp as beloppet, dag, Flikar, flikens, kr, OVERSIKT, Pil, st, tal, Talkort } from "@/components/oversikt/delar";
import { Diagram } from "@/components/oversikt/Diagram";
import { MojlighetRader, SaRaknat } from "@/components/oversikt/Mojligheter";
import { Urval } from "@/components/oversikt/Urval";
import { SER_ORDRAR } from "@/lib/b2b/insyn";
import { KALLA_NAMN } from "@/lib/forsaljning/rader";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { arPersonalMed, type Behorighet } from "@/lib/konto/roller";
import { har } from "@/lib/konto/session";
import { forslaget, kollektionen } from "@/lib/oversikt/atgard";
import { dashboard, type DashFilter, klubbnamn, ordrarna } from "@/lib/oversikt/dashboard";
import type { Fraga } from "@/lib/oversikt/filter";
import { mojligheter, SLAG } from "@/lib/oversikt/mojligheter";
import { excelfil, oversiktssida } from "@/lib/oversikt/sida";
import { shopOversikt } from "@/lib/oversikt/shoppar";
import { harSiffror } from "@/lib/oversikt/sok";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Klubben · Next Wave" };

const VISA = 12;

/** En klubb (krav U2 13.2, 13.3): försäljningen och utvecklingen, sortimentet, ordrarna och möjligheterna. */
export default async function Klubben({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Fraga> }) {
  const { id } = await params;
  if (!/^[a-z0-9-]{1,120}$/.test(id)) notFound();
  const SIDA = `${OVERSIKT}/klubb/${id}`;
  const sida = await oversiktssida({ ...(await searchParams), klubb: undefined }, SIDA);
  const { rapport, filter, med } = sida;
  const { vem, bolag, eget } = rapport;
  const urval = { ...sida.urval, klubbar: [id] };
  const [d, shop, ordrar, namnen, tillaten, finns] = await Promise.all([
    dashboard(urval),
    shopOversikt({ bolag: bolag.id, clubId: id, kategori: filter.kategori, sku: filter.artikel, allt: true }),
    ordrarna(urval, VISA),
    klubbnamn([id], bolag.id),
    tillatnaKlubbar(bolag.id, [id]),
    harSiffror(bolag.id, id),
  ]);
  // En klubb som bolaget varken arbetar med eller har något om finns inte här. Filtret spelar ingen roll för det.
  if (!finns && !(tillaten.length && namnen.has(id))) notFound();
  const namn = namnen.get(id) ?? id;
  const belopp = bolag.belopp;
  // En rad per artikel: det klubben har i shoppen eller på väg dit, och det som sålts utan att finnas där.
  const salt = new Map(d.produkter.map((p) => [p.sku, p]));
  const lagen = new Map<string, { titel: string; publicerade: number; vantar: number; atgard: number }>();
  for (const r of shop.rader) {
    if (r.lage === "avpublicerad" || r.lage === "utkast") continue;
    const l = lagen.get(r.sku) ?? { titel: salt.get(r.sku)?.titel ?? r.title, publicerade: 0, vantar: 0, atgard: 0 };
    if (r.lage === "publicerad") l.publicerade++;
    else if (r.lage === "åtgärd") l.atgard++;
    else l.vantar++;
    lagen.set(r.sku, l);
  }
  const sortiment = [...new Set([...lagen.keys(), ...salt.keys()])]
    .map((sku) => ({ sku, titel: lagen.get(sku)?.titel ?? salt.get(sku)!.titel, lage: lagen.get(sku), salt: salt.get(sku) }))
    .sort((x, y) => (y.salt?.antal ?? 0) - (x.salt?.antal ?? 0) || (y.lage?.publicerade ?? 0) - (x.lage?.publicerade ?? 0) || x.titel.localeCompare(y.titel, "sv"));
  // Två artiklar kan heta lika: då säger artikelnumret vilken det är.
  const likaNamn = new Set(sortiment.map((r) => r.titel).filter((t, i, alla) => alla.indexOf(t) !== i));
  const lagetext = (l: (typeof sortiment)[number]["lage"]) =>
    !l ? "Inte i shoppen" : [l.publicerade ? `${tal(l.publicerade)} ${l.publicerade === 1 ? "publicerad" : "publicerade"}` : "", l.vantar ? `${tal(l.vantar)} väntar` : "", l.atgard ? `${tal(l.atgard)} att åtgärda` : ""].filter(Boolean).join(" · ");
  const matt = belopp ? "forsaljning" : "antal";
  const orderlank = (o: (typeof ordrar.ordrar)[number]) =>
    !eget ? null : o.kalla === "bestallning" ? (har(vem, SER_ORDRAR) ? `/newwave/craft/bestallningar/${o.id}` : null) : o.kalla === "shop" && arPersonalMed(vem.behorigheter) ? `/newwave/craft/ordrar/${o.id}` : null;
  const excel = excelfil({ med: (s, a, e) => med(s, { ...a, klubb: id }, e) }, "oversikt");
  return (
    <div className="m-sida">
      <Sidhuvud
        oga={
          <Link href={med(flikens("klubbar"))} className="hover:text-[var(--m-ink)]">
            Klubbar
          </Link>
        }
        titel={namn}
      >
        <a href={excel} download className="m-knapp-tyst">
          Excel
        </a>
        {eget && har(vem, "salj") && har(vem, "bestalla") && d.shop.publicerade ? (
          <Link href={forslaget(id)} className="m-knapp-tyst">
            Gör ett förslag
          </Link>
        ) : null}
        {eget && har(vem, "design") ? (
          <Link href={kollektionen([id])} className="m-knapp">
            Skapa kollektion
          </Link>
        ) : null}
      </Sidhuvud>
      <Flikar filter={filter} rapport={rapport} />
      <Urval sida={SIDA} filter={filter} rapport={rapport} klubbar={[]} artikel={sida.artikel} falt={["bolag", "datum", "kalla", "artikel"]} />

      <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
        {belopp ? <Talkort i={0} namn="Försäljning" varde={kr(d.nu.forsaljning ?? 0)} nu={d.nu.forsaljning} fore={d.fore.forsaljning} under={d.nu.utanPris ? <p className="m-dam">{st(d.nu.utanPris)} utan pris</p> : null} /> : null}
        <Talkort i={1} namn="Sålda artiklar" varde={tal(d.nu.antal)} nu={d.nu.antal} fore={d.fore.antal} />
        <Talkort i={2} namn="Ordrar" varde={tal(d.nu.ordrar)} nu={d.nu.ordrar} fore={d.fore.ordrar} />
        <Talkort i={3} namn="Publicerade artiklar" varde={tal(d.shop.publicerade)} under={d.shop.vantar ? <p className="m-dam">{tal(d.shop.vantar)} väntar på uppladdning</p> : null} />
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

      <div className="grid gap-[14px] lg:grid-cols-2">
        <Kort
          rubrik="Sortiment"
          slut={
            shop.totalt > VISA ? (
              <Link href={`${flikens("shoppar")}?klubb=${id}${eget ? "" : `&bolag=${bolag.id}`}`} className="m-lank">
                Alla {tal(shop.totalt)}
              </Link>
            ) : null
          }
        >
          {sortiment.length ? (
            <ul>
              {sortiment.slice(0, VISA).map((r) => (
                <li key={r.sku}>
                  <Link href={med(SIDA, { artikel: filter.artikel === r.sku ? undefined : r.sku })} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{r.titel}</span>
                      <span className="m-dam block truncate">{[likaNamn.has(r.titel) ? r.sku : "", lagetext(r.lage)].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="grid justify-items-end">
                      <span className="flex items-center gap-2 font-semibold tabular-nums">
                        {r.salt ? <Andring kort nu={r.salt.antal} fore={r.salt.fore.antal} /> : null}
                        {st(r.salt?.antal ?? 0)}
                      </span>
                      {r.salt && r.salt.forsaljning !== null ? <span className="m-dam tabular-nums">{beloppet(r.salt)}</span> : null}
                    </span>
                    <span className="m-rund">
                      <Pil />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-tomt">Klubben har ingen shop än.</p>
          )}
        </Kort>
        <Kort rubrik="Ordrar" slut={ordrar.totalt ? <span className="m-antal">{tal(ordrar.totalt)}</span> : null}>
          {ordrar.ordrar.length ? (
            <ul>
              {ordrar.ordrar.map((o) => {
                const href = orderlank(o);
                const inne = (
                  <>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{o.nummer || "Utan ordernummer"}</span>
                      <span className="m-dam block truncate">
                        {dag(o.datum, true)} · {KALLA_NAMN[o.kalla]}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block font-semibold tabular-nums">{o.forsaljning !== null && !(o.utanPris && !o.forsaljning) ? kr(o.forsaljning) : st(o.antal)}</span>
                      {o.forsaljning !== null ? <span className="m-dam">{o.utanPris && !o.forsaljning ? "Utan pris" : st(o.antal)}</span> : null}
                    </span>
                    {href ? (
                      <span className="m-rund">
                        <Pil />
                      </span>
                    ) : (
                      <span />
                    )}
                  </>
                );
                const rad = "m-rad grid-cols-[minmax(0,1fr)_auto_36px]";
                return (
                  <li key={`${o.kalla}:${o.id}`}>
                    {href ? (
                      <Link href={href} className={`${rad} m-rad-klick`}>
                        {inne}
                      </Link>
                    ) : (
                      <div className={rad}>{inne}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="m-tomt">Inga ordrar under perioden.</p>
          )}
        </Kort>
      </div>
      <Suspense>
        <Mojligheter urval={urval} far={eget ? vem.behorigheter : []} klubb={(k) => med(`${OVERSIKT}/klubb/${k}`)} />
      </Suspense>
    </div>
  );
}

/** Räknas mot alla andra klubbar på ett helt år och får komma efteråt, så att klubbens siffror inte väntar på dem. */
async function Mojligheter({ urval, far, klubb }: { urval: DashFilter; far: readonly Behorighet[]; klubb: (id: string) => string }) {
  const chanser = await mojligheter(urval);
  return chanser.length ? (
    <Kort rubrik="Möjligheter" slut={<SaRaknat slag={SLAG} />}>
      <MojlighetRader rader={chanser} far={far} klubb={klubb} utanKlubb />
    </Kort>
  ) : null;
}
