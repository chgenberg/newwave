"use client";

import { AnimatePresence } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Crest, fmtN } from "@/components/newwave/craft/parts";
import { AgentLoader } from "@/components/newwave/shop/AgentLoader";
import { EfterGodkannande } from "@/components/nwg/EfterGodkannande";
import { Shoplank } from "@/components/koppling/Shoplank";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import { Produkt3D } from "@/components/nwg/Produkt3D";
import { AiMarke } from "@/components/newwave/AiMarke";
import { AI_ETIKETT, AI_ETIKETT_KOMPOSIT, AI_ETIKETT_TEXT } from "@/lib/ai/etikett";
import type { Markning } from "@/lib/ai/lage";
import type { Oversikt, OversiktKlubb, OversiktProdukt, OversiktUtkast } from "./socialaOversikt";
import { KOLLEKTION_STEG, Stegrad } from "./Stegrad";

/**
 * Steg 6 i klubbkollektionen: det som skapats när Craft godkänt, klubb för klubb – AI-bilderna, storyn, affischen,
 * filmen till Stories och TikTok, produkterna att vrida på i 3D och texterna till klubbens kanaler. Inget skickas
 * härifrån; mejlen går från Utskick.
 *
 * Sidan visar rubriker, bilder, lägen och knappar (mallen): inga förklaringar.
 *
 * AI-bilderna görs av kön på servern, högst ett visst antal i timmen, och filmerna klipps direkt efteråt: först
 * alla klubbars AI-bilder, sedan filmerna. Medan sidan står öppen driver den på kön, så att det går utan att vänta
 * på serverns minuttimer; stängs sidan gör timern resten. Laddningsbannern visar förloppet från 0 till 100 % över båda
 * delarna, med köläget som det är: hur många klubbar som har sina AI-bilder och sin film, och ungefär hur länge
 * AI-bilderna dröjer.
 */

const SIDA = 12;
/** Pausen mellan två anrop som driver kön: kort när något blev gjort, längre när kön inte hade något att göra just nu. */
const DRIV_PAUS_MS = 600;
const DRIV_VILA_MS = 8_000;
/** När fotografierna står i kö länge (timmens gräns) läser sidan om glest, som serverns timer går. */
const DRIV_KO_MS = 60_000;
/** Så länge står bannern kvar på 100 % när allt blivit klart medan sidan var öppen. */
const KLART_MS = 4_000;
const paus = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Så nära kön räknas som "görs nu". */
const NU_MIN = 4;
/** En sida som stått öppen så här länge slutar läsa om. */
const GE_UPP_MS = 12 * 3_600_000;
/** Klubbar per anrop när inlägg skapas i efterhand (samma tak som rutten har). */
const OMGANG = 250;

const plural = (n: number, one: string, many: string) => `${fmtN(n)} ${n === 1 ? one : many}`;
/** En uppskattad väntetid: "cirka 25 min", "cirka 1,5 tim", "cirka 6 tim". */
const tid = (min: number) =>
  min < 55 ? `cirka ${min <= 10 ? min : Math.round(min / 5) * 5} min` : `cirka ${(min < 170 ? Math.round(min / 30) / 2 : Math.round(min / 60)).toLocaleString("sv-SE")} tim`;
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} och ${names.at(-1)}` : (names[0] ?? ""));
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/** Plaggets namn utan varumärke: demoflödets äldre platshållare heter "Craft Hoodie", men plaggen är aldrig Crafts. */
const utanMarke = (namn: string) => namn.replace(/^Craft\s+/i, "");

async function las(designs: string, q: Record<string, string | number>): Promise<Oversikt | null> {
  const p = new URLSearchParams({ design: designs, ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)])) });
  const res = await fetch(`/api/v1/craft/innehall/oversikt?${p}`).catch(() => null);
  return res?.ok ? ((await res.json().catch(() => null)) as Oversikt | null) : null;
}

/** En bild i raden med klubbens material: AI-bilden, storyn eller affischen – eller en plats där AI-bilden kommer. */
function Bild({ titel, klubb, url, fyll = false, vantar, ai, markning }: { titel: string; klubb: string; url?: string; fyll?: boolean; vantar?: string; /** AI-märkningen i ord, när bilden är gjord med AI eller innehåller en AI-bild. */ ai?: string; markning: Markning }) {
  const ruta = "m-bild aspect-[2/3] w-full outline outline-1 -outline-offset-1 outline-[var(--m-line)]";
  return (
    <figure className="min-w-0">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" className={`${ruta} transition-opacity hover:opacity-90`} >
          {/* eslint-disable-next-line @next/next/no-img-element -- ritas eller sparas av servern */}
          <img src={url} alt={[titel, klubb, ai].filter(Boolean).join(". ")} loading="lazy" className={`absolute inset-0 ${fyll ? "!object-cover" : ""}`} />
        </a>
      ) : (
        <div className={`${ruta} bg-[var(--m-falt)] ${vantar ? "m-vanta" : ""}`}>
          <span className="m-dam px-4 text-center text-[12.5px]">{vantar ?? "Ingen AI-bild"}</span>
        </div>
      )}
      <figcaption className="mt-2 grid gap-0.5 px-0.5 text-[12.5px] font-semibold">
        <span className="truncate">{titel}</span>
        {url && ai ? <AiMarke m={markning} plats="under" text={ai === AI_ETIKETT ? undefined : ai} alltid /> : null}
      </figcaption>
    </figure>
  );
}

function Text({ kanal, text }: { kanal: string; text: string }) {
  const [kopierad, setKopierad] = useState(false);
  const kopiera = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setKopierad(true);
      setTimeout(() => setKopierad(false), 1800);
    } catch {
      // Urklipp kan vara avstängt i webbläsaren: texten går att markera och kopiera för hand.
    }
  };
  return (
    <div className="flex min-w-0 flex-col rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
      <div className="flex items-center justify-between gap-3">
        <p className="m-oga-utan">{kanal}</p>
        <button type="button" onClick={kopiera} className="m-knapp-tyst m-liten shrink-0 bg-[var(--m-surface)]" aria-live="polite">
          {kopierad ? "Kopierat" : "Kopiera"}
        </button>
      </div>
      <p className="mt-3 whitespace-pre-wrap text-[14px] leading-relaxed [overflow-wrap:anywhere]">{text}</p>
    </div>
  );
}

/**
 * Filmen till klubbens Stories och TikTok. Finns den visas spelaren; annars klipps den när Craft ber om det – hämtningen
 * av filmens första byte räcker för att servern ska göra och spara den.
 */
function Film({ film, gar, vantarFoton, auto, onKlar }: { film: OversiktUtkast["film"]; gar: boolean; vantarFoton: boolean; /** Kön klipper filmen av sig själv, efter fotografierna. */ auto: boolean; onKlar: () => void }) {
  const [gor, setGor] = useState(false);
  const [fel, setFel] = useState("");
  const skapa = async () => {
    setGor(true);
    setFel("");
    try {
      const res = await fetch(film.url, { headers: { Range: "bytes=0-1" } });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Filmen gick inte att göra.");
      onKlar();
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Filmen gick inte att göra.");
    } finally {
      setGor(false);
    }
  };
  const ruta = "relative aspect-[9/16] w-[200px] shrink-0 overflow-hidden rounded-[var(--m-r-sm)] sm:w-[220px]";
  return (
    <div className="flex flex-wrap items-end gap-4">
      {film.finns ? (
        <video key={film.url} src={film.url} poster={`${film.url}&omslag=1`} controls muted loop playsInline preload="metadata" className={`${ruta} bg-black object-cover`} />
      ) : (
        <div className={`${ruta} grid place-items-center bg-[var(--m-falt)] shadow-[inset_0_0_0_1px_var(--m-line)] ${gor ? "m-vanta" : ""}`}>
          <span className="m-dam px-4 text-center text-[12.5px]">
            {gor ? "Filmen klipps – upp till en halv minut" : auto ? (vantarFoton ? "Filmen klipps när AI-bilderna är klara" : "Filmen klipps strax") : gar ? "Ingen film än" : "Filmer går inte att göra här"}
          </span>
        </div>
      )}
      <div className="flex min-w-0 flex-col items-start gap-2 pb-1">
        {film.finns ? (
          <a href={`${film.url}&ladda=1`} className="m-knapp-tyst">
            Ladda ner
          </a>
        ) : gar && !auto ? (
          <button type="button" onClick={skapa} disabled={gor} className="m-knapp">
            {gor ? "Skapar…" : "Skapa filmen"}
          </button>
        ) : null}
        {fel ? (
          <p className="m-fel max-w-[30ch]" role="alert">
            {fel}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Klubbens produkter: en stor vy att vrida på i 3D, och produkterna att välja bland bredvid. */
function Produkter({ klubb, markning }: { klubb: OversiktKlubb; markning: Oversikt["markning"] }) {
  const [valdId, setValdId] = useState(klubb.products[0]?.id ?? "");
  const vald: OversiktProdukt | undefined = klubb.products.find((p) => p.id === valdId) ?? klubb.products[0];
  if (!vald) return <p className="m-dam">Klubben har inga produkter i designen.</p>;
  return (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,420px)_minmax(0,1fr)] sm:gap-6">
      <div className="min-w-0">
        {vald.tre ? (
          // Ny vy per produkt, så att varje plagg öppnas i 3D.
          <Produkt3D key={vald.id} tre={vald.tre} bild={vald.mockupUrl} alt={vald.title} start3d sparaSom={`${slug(klubb.clubName)}-${slug(utanMarke(vald.namn) || vald.title)}-3d`} markning={markning} />
        ) : (
          <div className="m-bild aspect-square w-full outline outline-1 -outline-offset-1 outline-[var(--m-line)]">
            {/* eslint-disable-next-line @next/next/no-img-element -- mockupen ritas per klubb */}
            {vald.mockupUrl ? <img src={vald.mockupUrl} alt={vald.title} className="absolute inset-0 p-4" /> : null}
          </div>
        )}
      </div>
      <div className="min-w-0">
        <p className="text-[16px] font-bold leading-snug tracking-[-0.015em] [overflow-wrap:anywhere]">{vald.title}</p>
        {klubb.products.length > 1 ? (
          <ul className="mt-3 grid grid-cols-3 gap-2 min-[520px]:grid-cols-4 sm:grid-cols-3 lg:grid-cols-4">
            {klubb.products.map((p) => {
              const on = p.id === vald.id;
              return (
                <li key={p.id} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setValdId(p.id)}
                    aria-pressed={on}
                    title={p.title}
                    className={`block w-full rounded-[var(--m-r-sm)] p-1 text-left transition-shadow ${on ? "shadow-[inset_0_0_0_2px_var(--m-ink)]" : "shadow-[inset_0_0_0_1px_var(--m-line)] hover:shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`}
                  >
                    <span className="m-bild aspect-square">
                      {/* eslint-disable-next-line @next/next/no-img-element -- mockupen ritas per klubb */}
                      {p.mockupUrl ? <img src={p.mockupUrl.replace("&s=800", "&s=480")} alt="" loading="lazy" className="absolute inset-0" /> : null}
                    </span>
                    <span className="m-dam mt-1 block truncate px-1 pb-0.5 text-[12px]">{utanMarke(p.namn) || p.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Stegraden på steg 6: de fem första stegen är klara och går inte att öppna – en ny kollektion börjar om från början.
 * (Ligger här och inte i sidan: stegens lista hör till en klientmodul och går inte att läsa i en serverkomponent.)
 * `design` och `klubbar` visas som tips när pekaren hålls över fliken.
 */
export function SocialaStegrad({ design, klubbar, className }: { design?: string; klubbar?: number; className?: string }) {
  const steg = KOLLEKTION_STEG.map((s) => ({
    ...s,
    done: s.id !== "sociala-medier",
    ...(design && s.id === "design" ? { note: design } : {}),
    ...(klubbar && s.id === "klubbar" ? { note: plural(klubbar, "klubb", "klubbar") } : {}),
  }));
  return <Stegrad steg={steg} aktivt="sociala-medier" className={className} />;
}

/**
 * `stoppade`: produkter som inte skapades för att bildgranskaren stoppade tryckets yta i plaggets färg (guiden skickar
 * antalet i adressen). `utanInlagg`: Craft valde att inte skapa inlägg när kollektionen godkändes.
 */
export function SocialaMedier({ initial, designIds, stoppade = 0, utanInlagg = false }: { initial: Oversikt; designIds: string[]; stoppade?: number; utanInlagg?: boolean }) {
  const designs = designIds.join(",");
  const [data, setData] = useState(initial);
  const [items, setItems] = useState(initial.items);
  const [valdId, setValdId] = useState(initial.items[0]?.clubId ?? "");
  const [laddar, setLaddar] = useState(false);
  /** Sidan har stått öppen så länge att den slutat läsa om köläget. */
  const [gavUpp, setGavUpp] = useState(false);
  const [skapar, setSkapar] = useState(false);
  const [fel, setFel] = useState("");

  const vald = items.find((k) => k.clubId === valdId) ?? items[0];
  const valdKlubb = vald?.clubId;
  const ko = data.fotoKo;
  const filmKo = data.filmKo;
  /** Kön har fotografier kvar att göra för kollektionen, och filmer kvar att klippa. */
  const koGar = Boolean(ko && ko.klara < ko.klubbar);
  const filmerGar = Boolean(filmKo && filmKo.klara < filmKo.klubbar);
  /** Den valda klubbens fotografier: på väg (`vantar`), och i så fall görs de nu eller står i kö. */
  const vantar = Boolean(vald?.foton.vantar);
  const nu = vantar && !vald?.foton.vilar && (vald?.foton.minuter ?? 0) <= NU_MIN;
  const lasOm = (vantar || koGar || filmerGar) && !gavUpp;
  /** Allt blev klart medan sidan stod öppen: bannern står kvar på 100 % en stund. */
  const [klartNyss, setKlartNyss] = useState(false);
  /** När sidan började läsa om köläget (sätts i effekten – renderingen får inte läsa klockan). */
  const oppnad = useRef(0);
  const forsta = useRef(true);

  // Kön på servern gör fotografierna och sedan filmerna. Medan sidan står öppen driver den på kön – annars går den en
  // gång i minuten – och läser om den valda klubben och köläget efter varje varv.
  useEffect(() => {
    if (!lasOm || !valdKlubb) return;
    if (!oppnad.current) oppnad.current = Date.now();
    let stop = false;
    const las1 = async (): Promise<Oversikt | null> => {
      const svar = await las(designs, { klubb: valdKlubb });
      const ny = svar?.items[0];
      if (stop || !svar || !ny) return null;
      setData((d) => (JSON.stringify([d.fotoKo, d.filmKo, d.attGodkanna]) === JSON.stringify([svar.fotoKo, svar.filmKo, svar.attGodkanna]) ? d : { ...d, fotoKo: svar.fotoKo, filmKo: svar.filmKo, attGodkanna: svar.attGodkanna, granska: svar.granska }));
      // Bara fotona och utkastet byts, så att 3D-vyn inte ritas om medan någon vrider på plagget.
      setItems((l) => l.map((k) => (k.clubId === ny.clubId && JSON.stringify([k.foton, k.draft]) !== JSON.stringify([ny.foton, ny.draft]) ? { ...k, foton: ny.foton, draft: ny.draft } : k)));
      // Det sista blev klart nu: bannern visar 100 % en stund innan den försvinner.
      const kvar = (svar.fotoKo ? svar.fotoKo.klubbar - svar.fotoKo.klara : 0) + (svar.filmKo ? svar.filmKo.klubbar - svar.filmKo.klara : 0);
      if (kvar <= 0 && !ny.foton.vantar) {
        setKlartNyss(true);
        setTimeout(() => setKlartNyss(false), KLART_MS);
      }
      return svar;
    };
    (async () => {
      // En klubb som väljs senare kan ha fått sina fotografier sedan sidan lästes: läs om den direkt.
      if (forsta.current) forsta.current = false;
      else await las1();
      while (!stop) {
        // En flik som ligger i bakgrunden driver inte kön; serverns timer går ändå.
        if (document.hidden) {
          await paus(DRIV_VILA_MS);
          continue;
        }
        if (Date.now() - oppnad.current > GE_UPP_MS) return setGavUpp(true);
        const res = await fetch("/api/v1/craft/innehall/kor", { method: "POST" }).catch(() => null);
        const gjort = (res?.ok ? ((await res.json().catch(() => null)) as { foton?: number; filmer?: number } | null) : null) ?? {};
        if (stop) return;
        const fore = Date.now();
        const svar = await las1();
        const lasTid = Date.now() - fore;
        // Blev inget gjort går kön redan på servern, eller så är timmens gräns för fotografier nådd: vänta före nästa
        // varv – längre när fotografierna står i kö länge, och aldrig tätare än att läsningen av en stor kollektion hinner med.
        const iKo = Boolean(svar?.fotoKo && svar.fotoKo.klara < svar.fotoKo.klubbar && (svar.fotoKo.minuter ?? 0) > NU_MIN);
        await paus(Math.max(gjort.foton || gjort.filmer ? DRIV_PAUS_MS : iKo ? DRIV_KO_MS : DRIV_VILA_MS, lasTid * 4));
      }
    })();
    return () => {
      stop = true;
    };
  }, [lasOm, valdKlubb, designs]);

  const visaFler = async () => {
    setLaddar(true);
    const ny = await las(designs, { offset: items.length, limit: SIDA });
    if (ny) {
      setData(ny);
      setItems((l) => [...l, ...ny.items.filter((k) => !l.some((x) => x.clubId === k.clubId))]);
    }
    setLaddar(false);
  };

  /** Inlägg och mejl i efterhand, för klubbarna som saknar dem. Nya utkast får sina fotografier av kön. */
  const skapa = async () => {
    setSkapar(true);
    setFel("");
    try {
      for (const d of data.utanUtkast) {
        for (let i = 0; i < d.clubIds.length; i += OMGANG) {
          const res = await fetch("/api/v1/craft/innehall", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId: d.designId, clubIds: d.clubIds.slice(i, i + OMGANG) }) });
          if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Kunde inte skapa innehållet.");
        }
      }
      const ny = await las(designs, { offset: 0, limit: Math.min(Math.max(items.length, SIDA), 48) });
      if (ny) {
        setData(ny);
        setItems(ny.items);
        setGavUpp(false);
        oppnad.current = Date.now();
      }
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Kunde inte skapa innehållet.");
    } finally {
      setSkapar(false);
    }
  };

  /** Filmen är klippt och sparad för klubbens utkast: visa spelaren. */
  const filmKlar = (clubId: string) => setItems((l) => l.map((k) => (k.clubId === clubId && k.draft ? { ...k, draft: { ...k.draft, film: { ...k.draft.film, finns: true } } } : k)));

  const utan = data.utanUtkast.reduce((n, d) => n + d.clubIds.length, 0);
  const kvar = data.clubs - items.length;
  const draft = vald?.draft ?? null;
  const fotoText = !vantar ? undefined : vald?.foton.vilar ? "Nytt försök senare" : nu ? "Görs nu" : "I kön";
  // Laddningsbannern: fotografierna för alla klubbar först, sedan filmerna, från 0 till 100 % över båda.
  const fotoKvar = ko ? Math.max(0, ko.klubbar - ko.klara) : 0;
  const filmKvar = filmKo ? Math.max(0, filmKo.klubbar - filmKo.klara) : 0;
  const arbetar = (fotoKvar > 0 || filmKvar > 0) && !gavUpp;
  const banner =
    arbetar || klartNyss ? (
      <AgentLoader
        key="materialet"
        inline
        title={filmKo ? "AI-bilderna och filmerna är klara" : "AI-bilderna är klara"}
        doneText=""
        stages={[fotoKvar > 0 ? "AI-bilderna görs…" : "Filmerna klipps…"]}
        done={(ko?.klara ?? 0) + (filmKo?.klara ?? 0)}
        total={(ko?.klubbar ?? 0) + (filmKo?.klubbar ?? 0)}
        complete={!arbetar}
        sub={
          fotoKvar > 0 && ko
            ? `AI-bilder klara för ${fmtN(ko.klara)} av ${plural(ko.klubbar, "klubb", "klubbar")}${ko.minuter ? ` · ${tid(ko.minuter)} kvar` : ""}${filmKo ? " · sedan filmerna" : ""}`
            : filmKo
              ? `Filmer klara för ${fmtN(filmKo.klara)} av ${plural(filmKo.klubbar, "klubb", "klubbar")}`
              : ""
        }
        seconds={Math.max(40, (ko?.minuter ?? fotoKvar) * 60 + filmKvar * 20)}
      />
    ) : null;
  /** Platserna för AI-bilderna visas när de finns eller görs. Med AI avstängt finns de inte. */
  const visaAi = Boolean(data.fotonKravs || vantar || vald?.foton.miljo || vald?.foton.plagg);
  const i3d = Boolean(vald?.products.some((x) => x.tre));

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-[14px]">
      <section className="m-kort m-upp grid gap-4 p-6 sm:p-8">
        <p className="m-oga">Godkänd</p>
        <h2 className="text-[26px] font-extrabold leading-[1.08] tracking-[-0.045em] [overflow-wrap:anywhere] [text-wrap:balance] sm:text-[34px]">
          {list(data.designs.map((d) => `”${d.name}”`))} {data.clubs ? `finns nu i ${plural(data.clubs, "klubbshop", "klubbshoppar")}` : "har inga produkter i klubbshopparna"}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className="m-marke">{plural(data.products, "produkt", "produkter")}</span>
          {data.drafts ? <span className="m-marke">{plural(data.drafts, "inlägg", "inlägg")}</span> : null}
          {data.drafts && !data.mejl.pa ? <span className="m-marke m-gul">{data.mejl.prov ? "Utskicket i provläge" : "Utskicket är inte påslaget"}</span> : null}
          {stoppade > 0 ? (
            <span className="m-marke m-rod" role="status">
              {plural(stoppade, "produkt skapades inte", "produkter skapades inte")}
            </span>
          ) : null}
          {ko?.vilar ? <span className="m-marke m-orange">AI-bilderna provas igen för {plural(ko.vilar, "klubb", "klubbar")}</span> : null}
        </div>
        <AnimatePresence>{banner ? <div>{banner}</div> : null}</AnimatePresence>
        {data.drafts ? (
          <div className="flex flex-wrap gap-2">
            {data.attGodkanna ? (
              <Link href={`/newwave/craft/utskick/granska?design=${encodeURIComponent(data.granska ?? designIds[0])}`} className="m-knapp">
                Granska AI-innehållet · {fmtN(data.attGodkanna)}
              </Link>
            ) : null}
            <Link href={`/newwave/craft/utskick?design=${encodeURIComponent(designIds[0])}`} className={data.attGodkanna ? "m-knapp-tyst" : "m-knapp"}>
              Skicka inlägget till klubbarna
            </Link>
          </div>
        ) : null}
      </section>

      <EfterGodkannande designIds={designIds} />

      {utan ? (
        <section className="m-kort flex flex-col gap-3 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-bold">{utan === data.clubs ? (utanInlagg ? "Kollektionen godkändes utan inlägg" : "Inga inlägg är skapade") : `${plural(utan, "klubb", "klubbar")} saknar inlägg`}</p>
            {fel ? (
              <p className="m-fel mt-1" role="alert">
                {fel}
              </p>
            ) : null}
          </div>
          <button type="button" onClick={skapa} disabled={skapar} className="m-knapp shrink-0">
            {skapar ? "Skapar…" : "Skapa inlägg och mejl"}
          </button>
        </section>
      ) : null}

      {vald ? (
        <>
          <div className="m-verktyg mt-2">
            {items.length > 1 || kvar > 0 ? (
              <div className="m-val mr-auto min-w-0 max-sm:w-full max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pb-1 max-sm:[scrollbar-width:none]" role="group" aria-label="Klubbar">
                {items.map((k) => {
                  const on = k.clubId === vald.clubId;
                  return (
                    <button key={k.clubId} type="button" onClick={() => setValdId(k.clubId)} aria-pressed={on} className="max-w-full shrink-0 gap-2 !pl-1">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--m-surface)]">
                        <Crest name={k.clubName} logo={k.logo || undefined} colors={[k.colors[0] ?? "#111111", k.colors[1] ?? "#FFFFFF"]} size={20} />
                      </span>
                      <span className="truncate">{k.clubName}</span>
                    </button>
                  );
                })}
                {kvar > 0 ? (
                  <button type="button" onClick={visaFler} disabled={laddar} className="shrink-0 !shadow-none underline underline-offset-4 disabled:opacity-50">
                    {laddar ? "Hämtar…" : `Visa fler (${fmtN(kvar)} till)`}
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="mr-auto flex min-w-0 items-center gap-2.5 font-bold">
                <Crest name={vald.clubName} logo={vald.logo || undefined} colors={[vald.colors[0] ?? "#111111", vald.colors[1] ?? "#FFFFFF"]} size={28} />
                <span className="truncate">{vald.clubName}</span>
              </p>
            )}
            <Shoplank clubId={vald.clubId} className="m-knapp-tyst m-liten">
              Öppna klubbens shop
            </Shoplank>
          </div>

          <div key={vald.clubId} className="m-upp grid min-w-0 grid-cols-[minmax(0,1fr)] gap-[14px]">
            {draft ? (
              <Kort
                rubrik="Bilderna"
                slut={
                  draft.gammalt.length || draft.attGodkanna ? (
                    <Link href={`/newwave/craft/utskick?design=${encodeURIComponent(draft.designId)}&utkast=${encodeURIComponent(draft.id)}`} className={`m-marke ${draft.gammalt.length ? "m-orange" : "m-gul"}`} title={draft.gammalt.join(" · ") || undefined}>
                      {draft.gammalt.length ? "Gammalt" : "Att godkänna"}
                    </Link>
                  ) : null
                }
              >
                <div className="grid grid-cols-2 gap-3 px-6 pb-6 sm:grid-cols-4">
                  {visaAi ? (
                    <>
                      <Bild titel="AI-bild i miljö" klubb={vald.clubName} url={draft.filer.aiMiljo} fyll vantar={fotoText} ai={AI_ETIKETT} markning={data.markning} />
                      <Bild titel="AI-bild av plagget" klubb={vald.clubName} url={draft.filer.aiPlagg} fyll vantar={fotoText} ai={AI_ETIKETT} markning={data.markning} />
                    </>
                  ) : null}
                  <Bild titel="Story" klubb={vald.clubName} url={draft.filer.story} ai={vald.foton.miljo ? AI_ETIKETT_KOMPOSIT : undefined} markning={data.markning} />
                  <Bild titel="Affisch" klubb={vald.clubName} url={draft.filer.affisch} ai={vald.foton.miljo ? AI_ETIKETT_KOMPOSIT : undefined} markning={data.markning} />
                </div>
                {vantar ? (
                  <p className="m-dam border-t border-[var(--m-line)] px-6 py-4" role="status">
                    {vald.foton.vilar
                      ? "AI-bilderna gick inte att göra. Nytt försök inom en halvtimme."
                      : nu
                        ? "AI-bilderna görs nu – ett par minuter."
                        : `AI-bilderna står i kö – ${tid(vald.foton.minuter ?? 0)}.`}
                  </p>
                ) : data.fotonKravs && (!vald.foton.miljo || !vald.foton.plagg) ? (
                  <p className="m-dam border-t border-[var(--m-line)] px-6 py-4">AI-bilderna görs per produkt under Utskick.</p>
                ) : null}
              </Kort>
            ) : null}

            {draft ? (
              <Kort rubrik="Filmen">
                <div className="px-6 pb-6">
                  <Film key={draft.film.url} film={draft.film} gar={data.filmGar} vantarFoton={vantar} auto={draft.film.iKo && !gavUpp} onKlar={() => filmKlar(vald.clubId)} />
                </div>
              </Kort>
            ) : null}

            <Kort rubrik={i3d ? "Produkterna i 3D" : "Produkterna"}>
              <div className="px-6 pb-6">
                <Produkter klubb={vald} markning={data.markning} />
              </div>
            </Kort>

            {draft ? (
              <Kort
                rubrik="Texterna"
                slut={!draft.harAdress ? <span className="m-marke m-orange">E-postadress saknas</span> : draft.status === "skickat" ? <span className="m-marke m-gron">Mejlet är skickat</span> : null}
              >
                <div className="grid gap-3 px-6 sm:grid-cols-2">
                  <Text kanal="Instagram" text={draft.texts.instagram} />
                  <Text kanal="Facebook" text={draft.texts.facebook} />
                </div>
                {draft.aiTexter ? (
                  <p className="px-6 pt-3">
                    <AiMarke m={data.markning} plats="under" text={AI_ETIKETT_TEXT} alltid />
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2 px-6 pb-6 pt-4">
                  <a href={draft.filer.mejl} target="_blank" rel="noreferrer" className="m-knapp-tyst m-liten">
                    Förhandsvisa mejlet
                  </a>
                  <a href={draft.filer.paket ?? draft.filer.paketAllt} className="m-knapp-tyst m-liten">
                    {draft.filer.paket ? "Ladda ner paketet" : "Ladda ner allt, internt"}
                  </a>
                </div>
              </Kort>
            ) : (
              <p className="m-kort m-dam px-6 py-5">Klubben har inget inlägg än.</p>
            )}
          </div>
        </>
      ) : (
        <p className="m-kort m-dam px-6 py-5">Designen har inga publicerade produkter i någon klubbshop.</p>
      )}
    </div>
  );
}
