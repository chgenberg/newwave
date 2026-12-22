import { bildadress } from "@/lib/salj/delning";
import type { Dokumentsida } from "@/lib/salj/sidor";
import { dovPa, pa, scenen } from "@/lib/salj/farg";
import { designen } from "@/lib/salj/rita";
import { saljTexter } from "@/lib/salj/texter";
import type { Vara } from "@/lib/salj/underlag";
import type { Bildkalla } from "@/lib/salj/yta";

type Bild = (b: Bildkalla, bredd: number) => string;

/** Säljmaterialet på en telefon: samma sidor och texter, i läsbar storlek under varandra. */
export function Smal({ sidor, lank }: { sidor: Dokumentsida[]; lank: { token: string; dokument: string; utgar: number; land?: string } }) {
  const src: Bild = (b, w) => `${bildadress(lank.token, lank.dokument, b, w, lank.utgar)}${lank.land ? `&land=${lank.land}` : ""}`;
  // Produkten visas en gång, med den egna sidans rubrik och text när den har en. Översikten, uppgifterna och priserna
  // handlar om samma produkter: de ger ett kort var för dem som inte redan har ett.
  const egna = new Map(sidor.flatMap((s) => (s.slag === "produkt" ? [[s.vara.id, { rubrik: s.rubrik, text: s.text }] as const] : [])));
  const oversikt = new Set(sidor.flatMap((s) => (s.slag === "produkter" ? s.varor.map((v) => v.id) : [])));
  const visade = new Set([...oversikt, ...egna.keys()]);
  const mal = new Set(sidor.map((s) => s.id));
  return (
    <div className="grid gap-[14px]">
      {sidor.map((s) => {
        if (s.slag === "produkt" && oversikt.has(s.vara.id)) return null;
        if (s.slag !== "detaljer" && s.slag !== "priser") return <Del key={s.id} s={s} src={src} egna={egna} mal={mal} />;
        const kvar = s.varor.filter((v) => !visade.has(v.id));
        kvar.forEach((v) => visade.add(v.id));
        return kvar.length ? <Del key={s.id} s={{ ...s, varor: kvar }} src={src} egna={egna} mal={mal} /> : null;
      })}
    </div>
  );
}

/* eslint-disable @next/next/no-img-element -- bilderna kommer genom den signerade länken */
function Del({ s, src, egna, mal }: { s: Dokumentsida; src: Bild; /** Produktsidornas egna rubriker och texter. */ egna: Map<string, { rubrik: string; text: string }>; /** Sidorna som är med: dem går innehållet att länka till. */ mal: Set<string> }) {
  const t = saljTexter(s.sprak);
  const { scen } = scenen(s.farger);
  const text = s.text ? <p className="whitespace-pre-line text-[15px] leading-[1.55]">{s.text}</p> : null;
  switch (s.slag) {
    case "omslag":
    case "klubb": {
      const farg = s.slag === "omslag" && s.marken.length ? "#111111" : scen;
      return (
        <section id={s.id} className="scroll-mt-4 overflow-hidden rounded-[var(--m-r)]" style={{ background: farg, color: pa(farg) }}>
          <div className="grid gap-4 p-6">
            {s.slag === "omslag" && s.marken.length ? (
              <div className="grid grid-cols-4 gap-2">
                {s.marken.map((m, i) => (
                  <span key={i} className="relative aspect-square rounded-[12px] bg-white">
                    <img src={src(m, 240)} alt="" className="absolute inset-0 h-full w-full object-contain p-2" />
                  </span>
                ))}
              </div>
            ) : s.marke ? (
              <span className="relative h-20 w-20 rounded-[16px] bg-white">
                <img src={src(s.marke, 240)} alt="" className="absolute inset-0 h-full w-full object-contain p-3" />
              </span>
            ) : null}
            <div className="grid gap-2">
              {s.slag === "omslag" ? <p className="text-[13px] font-semibold" style={{ color: dovPa(farg) }}>{s.oga}</p> : null}
              <h2 className="text-[30px] font-bold leading-[1.1] [overflow-wrap:anywhere]">{s.rubrik}</h2>
              <p className="text-[14px]" style={{ color: dovPa(farg) }}>
                {(s.slag === "klubb" && s.text) || s.rad}
              </p>
            </div>
          </div>
          {s.bild ? <img src={src(s.bild, 960)} alt={s.alt} className={`w-full bg-white ${s.slag === "omslag" && s.bildfyller ? "" : "max-h-[80vw] object-contain p-6"}`} /> : null}
          {s.slag === "omslag" && s.under ? <p className="bg-white px-4 py-2 text-[12px] text-[var(--m-muted)]">{s.under}</p> : null}
        </section>
      );
    }
    case "innehall":
      return (
        <section className="m-kort m-lista">
          <div className="m-list-huvud">
            <h2 className="m-rubrik2">{s.rubrik}</h2>
          </div>
          <ul>
            {s.rader.map((r) => (
              <li key={r.mal}>
                <a href={mal.has(r.mal) ? `#${r.mal}` : undefined} className="m-rad grid-cols-[36px_minmax(0,1fr)_auto]">
                  {r.marke ? <img src={src(r.marke, 240)} alt="" className="h-9 w-9 object-contain" /> : <span className="h-9 w-9 rounded-[8px]" style={{ background: scenen(r.farger).scen }} />}
                  <span className="font-semibold">{r.namn}</span>
                  <span className="m-dam">{r.rad}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      );
    case "ide":
      return (
        <section className="m-kort grid gap-4 p-6">
          <h2 className="m-rubrik2 text-[22px]">{s.rubrik}</h2>
          {text}
          {s.punkter.length ? <Punkterna rader={s.punkter} /> : null}
          <div className="grid grid-cols-2 gap-2">
            {s.bilder.map((b, i) => (
              <span key={i} className="m-bild aspect-square [&>img]:absolute [&>img]:inset-0">
                <img src={src(b.kalla, 480)} alt={b.alt} loading="lazy" />
              </span>
            ))}
          </div>
        </section>
      );
    case "produkter":
      return (
        <section id={s.id} className="grid scroll-mt-4 gap-[14px]">
          <div className="grid gap-2 px-1 pt-4">
            <h2 className="m-rubrik2 text-[22px]">{s.rubrik}</h2>
            {text}
            {s.punkter.length ? <Punkterna rader={s.punkter} /> : null}
            {s.prisnot ? <p className="m-dam">{s.prisnot}</p> : null}
          </div>
          {s.varor.map((v) => (
            <Produkt key={v.id} v={v} s={s} src={src} design={designen(v, s.varor)} {...egna.get(v.id)} />
          ))}
        </section>
      );
    case "detaljer":
    case "priser":
      return (
        <section id={s.id} className="grid scroll-mt-4 gap-[14px]">
          <div className="grid gap-2 px-1 pt-4">
            <h2 className="m-rubrik2 text-[22px]">{s.rubrik}</h2>
            {s.slag === "priser" && s.prisnot ? <p className="m-dam">{s.prisnot}</p> : null}
          </div>
          {s.varor.map((v) => (
            <Produkt key={v.id} v={v} s={s} src={src} design={designen(v, s.varor)} />
          ))}
        </section>
      );
    case "produkt":
      return <Produkt v={s.vara} s={s} src={src} rubrik={s.rubrik} text={s.text} />;
    case "bild":
      return (
        <section className="grid gap-2">
          {s.rubrik ? <h2 className="m-rubrik2 px-1 pt-4 text-[22px]">{s.rubrik}</h2> : null}
          {s.bilder.map((b) => (
            <figure key={b.id} className="m-kort overflow-hidden">
              <img src={src(b.kalla, 960)} alt={b.alt} loading="lazy" className="w-full" />
              {b.under ? <figcaption className="m-dam px-4 py-2">{b.under}</figcaption> : null}
            </figure>
          ))}
          {text}
        </section>
      );
    case "bestall": {
      const k = s.kontakt;
      return (
        <section className="m-kort grid gap-5 p-6">
          <h2 className="m-rubrik2 text-[22px]">{s.rubrik}</h2>
          <ol className="grid gap-3">
            {(s.text ? s.text.split("\n").filter(Boolean) : s.steg).map((r, i) => (
              <li key={i} className="grid grid-cols-[28px_minmax(0,1fr)] gap-2 text-[15px] leading-[1.45]">
                <span className="font-bold">{i + 1}</span>
                {r}
              </li>
            ))}
          </ol>
          {s.lank ? (
            <a href={s.lank} className="m-knapp m-bred" rel="noopener" target="_blank">
              {s.shop}
            </a>
          ) : null}
          {k.namn || k.epost || k.telefon ? (
            <div className="grid gap-1 text-[15px]">
              <h3 className="font-semibold">{t.kontakt}</h3>
              {k.namn ? <span>{k.namn}</span> : null}
              {k.epost ? <a href={`mailto:${k.epost}`} className="m-lank [overflow-wrap:anywhere]">{k.epost}</a> : null}
              {k.telefon ? <a href={`tel:${k.telefon.replace(/[^+\d]/g, "")}`} className="m-lank">{k.telefon}</a> : null}
            </div>
          ) : null}
          {s.villkor ? (
            <div className="grid gap-1">
              <h3 className="text-[15px] font-semibold">{t.villkor}</h3>
              <p className="m-dam whitespace-pre-line">{s.villkor}</p>
            </div>
          ) : null}
        </section>
      );
    }
  }
}

const Punkterna = ({ rader }: { rader: string[] }) => (
  <ul className="grid gap-1 text-[15px] leading-[1.45]">
    {rader.map((r) => (
      <li key={r} className="grid grid-cols-[14px_minmax(0,1fr)]">
        <span aria-hidden>•</span>
        {r}
      </li>
    ))}
  </ul>
);

function Produkt({ v, s, src, design, rubrik, text }: { v: Vara; s: Dokumentsida; src: Bild; /** Designens namn, när ett likadant plagg finns i en annan design. */ design?: string; rubrik?: string; text?: string }) {
  const t = saljTexter(s.sprak);
  const punkter = text === undefined ? v.argument : text.split("\n").filter(Boolean);
  const rader: [string, string | undefined][] = [
    [t.artikelnr, v.artikelnr],
    [t.farg, v.farg],
    [t.storlekar, v.storlekar],
    [t.tryck, v.tryck],
    [t.tillval, v.tillval],
    [t.minstaAntal, v.minst > 1 ? t.st(v.minst) : undefined],
  ];
  return (
    <article className="m-kort grid gap-4 p-4">
      {v.bild ? (
        <span className="m-bild aspect-square [&>img]:absolute [&>img]:inset-0">
          <img src={src(v.bild, 960)} alt={v.titel} loading="lazy" />
        </span>
      ) : null}
      <div className="grid gap-3 px-1 pb-1">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-[17px] font-semibold leading-[1.25]">
            {rubrik ?? v.titel}
            {design ? <span className="m-dam block text-[13.5px] font-normal">{design}</span> : null}
          </h3>
          {v.pris ? <span className="shrink-0 font-semibold">{v.pris}</span> : null}
        </div>
        {punkter.length ? <Punkterna rader={punkter} /> : null}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13.5px]">
          {rader.map(([namn, varde]) =>
            varde ? (
              <div key={namn} className="contents">
                <dt className="text-[var(--m-muted)]">{namn}</dt>
                <dd>{varde}</dd>
              </div>
            ) : null,
          )}
        </dl>
      </div>
    </article>
  );
}
