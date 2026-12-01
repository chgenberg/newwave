"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Crest, fmtN } from "@/components/newwave/craft/parts";
import { EfterGodkannande } from "@/components/nwg/EfterGodkannande";
import { Produkt3D } from "@/components/nwg/Produkt3D";
import { Info } from "./Info";
import type { Oversikt, OversiktKlubb, OversiktProdukt, OversiktUtkast } from "./socialaOversikt";
import { KOLLEKTION_STEG, Stegrad } from "./Stegrad";

/**
 * Steg 6 i klubbkollektionen: det som skapats när Craft godkänt, klubb för klubb – fotografierna, storyn, affischen,
 * filmen till Stories och TikTok, produkterna att vrida på i 3D och texterna till klubbens kanaler. Inget skickas
 * härifrån; mejlen går från Utskick.
 *
 * Sidan visar rubriker, bilder och knappar. Förklaringarna ligger bakom frågetecknen (`Info`).
 *
 * Fotografierna görs av kön på servern. Saknas de läser sidan om klubben var tolfte sekund tills de finns, i högst tio
 * minuter. Sidan beställer aldrig några foton själv. Filmen klipps när Craft ber om den (ingen bildmodell).
 */

const SIDA = 12;
const LAS_OM_MS = 12_000;
const GE_UPP_MS = 10 * 60_000;
/** Klubbar per anrop när inlägg skapas i efterhand (samma tak som rutten har). */
const OMGANG = 250;

const plural = (n: number, one: string, many: string) => `${fmtN(n)} ${n === 1 ? one : many}`;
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

/** En bild i raden med klubbens material: fotot, storyn eller affischen – eller en plats där fotot kommer. */
function Bild({ titel, url, fyll = false, vantar }: { titel: string; url?: string; fyll?: boolean; vantar?: string }) {
  const ruta = "relative block aspect-[2/3] w-full overflow-hidden rounded-2xl bg-[var(--nw-soft)]";
  return (
    <figure className="min-w-0">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" className={`${ruta} transition hover:opacity-90`} aria-label={`Öppna ${titel.toLowerCase()}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ritas eller sparas av servern */}
          <img src={url} alt="" loading="lazy" className={`absolute inset-0 h-full w-full ${fyll ? "object-cover" : "object-contain"}`} />
        </a>
      ) : (
        <div className={`${ruta} grid place-items-center ${vantar ? "animate-pulse" : ""}`}>
          <span className="px-4 text-center text-[12.5px] leading-snug text-[var(--nw-muted)]">{vantar ?? "Inget fotografi"}</span>
        </div>
      )}
      <figcaption className="mt-1.5 truncate px-0.5 text-[12.5px] text-[var(--nw-muted)] [text-wrap:nowrap]">{titel}</figcaption>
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
    <div className="flex min-w-0 flex-col rounded-2xl bg-[var(--nw-soft)] p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[12px] font-medium uppercase tracking-[0.1em] text-[var(--nw-muted)]">{kanal}</p>
        <button type="button" onClick={kopiera} className="nw-chip h-8 shrink-0 bg-white px-3 hover:border-[var(--nw-ink)]" aria-live="polite">
          {kopierad ? "Kopierat" : "Kopiera"}
        </button>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--nw-ink)] [overflow-wrap:anywhere]">{text}</p>
    </div>
  );
}

/**
 * Filmen till klubbens Stories och TikTok. Finns den visas spelaren; annars klipps den när Craft ber om det – hämtningen
 * av filmens första byte räcker för att servern ska göra och spara den.
 */
function Film({ film, gar, vantarFoton, onKlar }: { film: OversiktUtkast["film"]; gar: boolean; vantarFoton: boolean; onKlar: () => void }) {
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
  const ruta = "relative aspect-[9/16] w-[200px] shrink-0 overflow-hidden rounded-2xl bg-[var(--nw-soft)] sm:w-[220px]";
  return (
    <div className="flex flex-wrap items-end gap-4">
      {film.finns ? (
        <video key={film.url} src={film.url} poster={`${film.url}&omslag=1`} controls muted loop playsInline preload="metadata" className={`${ruta} bg-black object-cover`} />
      ) : (
        <div className={`${ruta} grid place-items-center ${gor ? "animate-pulse" : ""}`}>
          <span className="px-4 text-center text-[12.5px] leading-snug text-[var(--nw-muted)]">{gor ? "Filmen klipps – upp till en halv minut" : gar ? "Ingen film än" : "Filmer går inte att göra här"}</span>
        </div>
      )}
      <div className="flex min-w-0 flex-col items-start gap-2 pb-1">
        {film.finns ? (
          <a href={`${film.url}&ladda=1`} className="nw-btn nw-btn-ghost">
            Ladda ner
          </a>
        ) : gar ? (
          <button type="button" onClick={skapa} disabled={gor} className="nw-btn disabled:opacity-50">
            {gor ? "Skapar…" : "Skapa filmen"}
          </button>
        ) : null}
        {!film.finns && vantarFoton && !gor ? <p className="max-w-[26ch] text-[12.5px] text-[var(--nw-muted)]">Bäst när fotografierna är klara.</p> : null}
        {fel ? (
          <p className="max-w-[30ch] text-[12.5px] text-[#9B1C1C]" role="alert">
            {fel}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Klubbens produkter: en stor vy att vrida på i 3D, och produkterna att välja bland bredvid. */
function Produkter({ klubb }: { klubb: OversiktKlubb }) {
  const [valdId, setValdId] = useState(klubb.products[0]?.id ?? "");
  const vald: OversiktProdukt | undefined = klubb.products.find((p) => p.id === valdId) ?? klubb.products[0];
  if (!vald) return <p className="rounded-2xl bg-[var(--nw-soft)] p-4 text-[13.5px] text-[var(--nw-muted)]">Klubben har inga produkter i designen.</p>;
  return (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,420px)_minmax(0,1fr)] sm:gap-6">
      <div className="min-w-0">
        {vald.tre ? (
          // Ny vy per produkt, så att varje plagg öppnas i 3D.
          <Produkt3D key={vald.id} tre={vald.tre} bild={vald.mockupUrl} alt={vald.title} start3d sparaSom={`${slug(klubb.clubName)}-${slug(utanMarke(vald.namn) || vald.title)}-3d`} />
        ) : (
          <div className="relative aspect-square w-full overflow-hidden rounded-[24px] bg-[#F3F2EF]">
            {/* eslint-disable-next-line @next/next/no-img-element -- mockupen ritas per klubb */}
            {vald.mockupUrl ? <img src={vald.mockupUrl} alt={vald.title} className="absolute inset-0 h-full w-full object-contain p-4" /> : null}
          </div>
        )}
      </div>
      <div className="min-w-0">
        <p className="text-[15px] font-semibold leading-snug text-[var(--nw-ink)] [overflow-wrap:anywhere]">{vald.title}</p>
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
                    className={`block w-full rounded-2xl border p-1 text-left transition-all ${on ? "border-[var(--nw-ink)] ring-1 ring-[var(--nw-ink)]" : "border-[var(--nw-line)] hover:border-[#bdbdb8]"}`}
                  >
                    <span className="relative block aspect-square overflow-hidden rounded-xl bg-[var(--nw-soft)]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- mockupen ritas per klubb */}
                      {p.mockupUrl ? <img src={p.mockupUrl.replace("&s=800", "&s=480")} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain" /> : null}
                    </span>
                    <span className="mt-1 block truncate px-1 pb-0.5 text-[11.5px] text-[var(--nw-muted)]">{utanMarke(p.namn) || p.title}</span>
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

/** En rubrik, med förklaringen bakom ett frågetecken intill. */
function Rubrik({ children, info, om }: { children: React.ReactNode; info?: React.ReactNode; om?: string }) {
  return (
    <div className="flex items-center gap-2">
      <h3 className="text-[15px] font-semibold text-[var(--nw-ink)]">{children}</h3>
      {info ? <Info label={om ?? "Förklaring"}>{info}</Info> : null}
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
  /** Klubbar där sidan slutat vänta på fotografierna. */
  const [gavUpp, setGavUpp] = useState<string[]>([]);
  const [skapar, setSkapar] = useState(false);
  const [fel, setFel] = useState("");

  const vald = items.find((k) => k.clubId === valdId) ?? items[0];
  const vantar = Boolean(vald?.foton.vantar) && !gavUpp.includes(vald?.clubId ?? "");
  const valdKlubb = vald?.clubId;

  // Fotografierna görs av kön på servern: läs om den valda klubben tills de finns.
  useEffect(() => {
    if (!vantar || !valdKlubb) return;
    let stop = false;
    const start = Date.now();
    const t = setInterval(async () => {
      if (Date.now() - start > GE_UPP_MS) {
        clearInterval(t);
        if (!stop) setGavUpp((l) => [...l, valdKlubb]);
        return;
      }
      const ny = (await las(designs, { klubb: valdKlubb }))?.items[0];
      if (stop || !ny) return;
      // Bara fotona och utkastet byts, så att 3D-vyn inte ritas om medan någon vrider på plagget.
      setItems((l) => l.map((k) => (k.clubId === ny.clubId && JSON.stringify([k.foton, k.draft]) !== JSON.stringify([ny.foton, ny.draft]) ? { ...k, foton: ny.foton, draft: ny.draft } : k)));
    }, LAS_OM_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [vantar, valdKlubb, designs]);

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
        setGavUpp([]);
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
  const forsta = items[0];
  const kvar = data.clubs - items.length;
  const draft = vald?.draft ?? null;
  const fotoText = vantar ? "Görs nu" : undefined;
  const i3d = Boolean(vald?.products.some((x) => x.tre));

  return (
    <div className="mt-5 flex flex-col gap-8">
      <section className="nw-fade rounded-[28px] bg-[var(--nw-soft)] p-6 sm:p-8">
        <p className="text-[12.5px] font-medium uppercase tracking-[0.1em] text-[var(--nw-muted)]">Godkänd</p>
        <h2 className="nw-club-heading mt-2 text-[24px] leading-tight text-[var(--club)] [overflow-wrap:anywhere] sm:text-[28px]">
          {list(data.designs.map((d) => `”${d.name}”`))} {data.clubs ? `finns nu i ${plural(data.clubs, "klubbshop", "klubbshoppar")}` : "har inga produkter i klubbshopparna"}
        </h2>
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14.5px] text-[var(--nw-muted)]">
          <span>
            {plural(data.products, "produkt", "produkter")}
            {data.drafts ? ` · ${plural(data.drafts, "inlägg", "inlägg")}` : ""}
          </span>
          <Info label="Om kollektionen">
            Varje klubb har fått designen med sitt eget namn, sina färger och sitt märke.{data.drafts ? " Till varje klubb finns ett inlägg: fotografier, story, affisch, film, texter och ett mejl." : ""}
            {data.drafts && !data.mejl.pa ? (data.mejl.prov ? " Utskicket är i provläge: mejlen går till provadressen, inte till klubbarna." : " Inget skickas till klubbarna än – utskicket är inte påslaget.") : ""}
          </Info>
        </p>
        {stoppade > 0 ? (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-[var(--nw-ink)]" role="status">
            <span>{plural(stoppade, "produkt skapades inte", "produkter skapades inte")}</span>
            <Info label="Om produkterna som inte skapades">Bildgranskaren stoppade tryckets yta i den färgen – trycket hade hamnat över ett snöre, en dragkedja, en ficka eller en söm. Välj en annan färg eller yta för plagget och godkänn igen för att få med {stoppade === 1 ? "den" : "dem"}.</Info>
          </p>
        ) : null}
        <EfterGodkannande designIds={designIds} />
        <div className="mt-5 flex flex-wrap gap-2">
          {data.drafts ? (
            <Link href={`/newwave/craft/utskick?design=${encodeURIComponent(designIds[0])}`} className="nw-btn">
              Skicka inlägget till klubbarna
            </Link>
          ) : null}
          {forsta ? (
            <a href={`/intersport/${forsta.clubId}`} target="_blank" rel="noreferrer" className={`nw-btn ${data.drafts ? "nw-btn-ghost" : ""}`}>
              Öppna {forsta.clubName} shop
            </a>
          ) : null}
          <Link href="/newwave/craft/klubbkollektion" className="nw-btn nw-btn-ghost">
            Ny kollektion
          </Link>
        </div>
      </section>

      {utan ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-[var(--nw-line)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-medium text-[var(--nw-ink)]">
              <span>{utan === data.clubs ? (utanInlagg ? "Kollektionen godkändes utan inlägg" : "Inga inlägg är skapade") : `${plural(utan, "klubb", "klubbar")} saknar inlägg`}</span>
              <Info label="Om inläggen">Ett inlägg per klubb: texter till sociala medier, story, affisch, film och ett mejl. Fotografierna görs efteråt, i bakgrunden.</Info>
            </p>
            {fel ? (
              <p className="mt-1 text-[13px] text-[#9B1C1C]" role="alert">
                {fel}
              </p>
            ) : null}
          </div>
          <button type="button" onClick={skapa} disabled={skapar} className="nw-btn shrink-0 disabled:opacity-50">
            {skapar ? "Skapar…" : "Skapa inlägg och mejl"}
          </button>
        </section>
      ) : null}

      {vald ? (
        <section>
          <Rubrik om="Om klubbens material" info={data.clubs > 1 ? "Välj en klubb för att se det den får: bilderna, filmen, produkterna och texterna." : "Det klubben får: bilderna, filmen, produkterna och texterna."}>
            Klubbens material
          </Rubrik>
          {items.length > 1 || kvar > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Klubbar">
              {items.map((k) => {
                const on = k.clubId === vald.clubId;
                return (
                  <button
                    key={k.clubId}
                    type="button"
                    onClick={() => setValdId(k.clubId)}
                    aria-pressed={on}
                    className={`inline-flex h-9 max-w-full items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 text-[13px] transition-colors ${on ? "border-[var(--nw-ink)] bg-[var(--nw-ink)] text-white" : "border-[var(--nw-line)] text-[var(--nw-ink)] hover:border-[var(--nw-ink)]"}`}
                  >
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white">
                      <Crest name={k.clubName} logo={k.logo || undefined} colors={[k.colors[0] ?? "#111111", k.colors[1] ?? "#FFFFFF"]} size={20} />
                    </span>
                    <span className="truncate">{k.clubName}</span>
                  </button>
                );
              })}
              {kvar > 0 ? (
                <button type="button" onClick={visaFler} disabled={laddar} className="nw-hit text-[13px] font-medium text-[var(--nw-ink)] underline underline-offset-4 disabled:opacity-50">
                  {laddar ? "Hämtar…" : `Visa fler (${fmtN(kvar)} till)`}
                </button>
              ) : null}
            </div>
          ) : null}

          <div key={vald.clubId} className="nw-fade mt-5 flex flex-col gap-8">
            {draft ? (
              <div>
                <Rubrik
                  om="Om bilderna"
                  info={
                    <>
                      Två fotografier gjorda med bildmodellen – plagget på en person i klubbens miljö och plagget för sig – och storyn och affischen. Klicka på en bild för att öppna den i full storlek.
                      {!vantar && !vald.foton.vantar && (!vald.foton.miljo || !vald.foton.plagg)
                        ? data.fotonKravs
                          ? " Det här inlägget är äldre än fotografierna, så de görs inte av sig själva. De går att göra per produkt under Utskick."
                          : " Fotografier görs inte här: bildmodellen är inte inställd på servern."
                        : ""}
                    </>
                  }
                >
                  Bilderna
                </Rubrik>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Bild titel="Foto i klubbens miljö" url={vald.foton.miljo} fyll vantar={fotoText} />
                  <Bild titel="Foto på plagget" url={vald.foton.plagg} fyll vantar={fotoText} />
                  <Bild titel="Story" url={draft.filer.story} />
                  <Bild titel="Affisch" url={draft.filer.affisch} />
                </div>
                {vantar ? (
                  <p className="mt-2 text-[13px] text-[var(--nw-muted)]" role="status">
                    Fotografierna görs nu – ett par minuter.
                  </p>
                ) : vald.foton.vantar ? (
                  <p className="mt-2 text-[13px] text-[var(--nw-muted)]" role="status">
                    Fotografierna är inte klara än.
                  </p>
                ) : null}
              </div>
            ) : null}

            {draft ? (
              <div>
                <Rubrik om="Om filmen" info="Tio sekunder, stående (1080 × 1920), till Instagram Stories, Reels och TikTok. Klippt av klubbens fotografier, produkterna och märket, i klubbens färger – ingen bildmodell. När fotografierna kommer görs filmen om med dem.">
                  Filmen
                </Rubrik>
                <div className="mt-3">
                  <Film key={draft.film.url} film={draft.film} gar={data.filmGar} vantarFoton={vantar} onKlar={() => filmKlar(vald.clubId)} />
                </div>
              </div>
            ) : null}

            <div>
              <Rubrik
                om="Om produkterna"
                info={i3d ? "Dra i plagget för att vrida det. Trycket sitter i samma yta som på fotot och i tryckfilen. ”Spara bilden” laddar ner 3D-vyn som den står, till ett inlägg. 3D-bilderna är till för er och klubben – New Wave får bara bilden på plagget med märket." : "Plaggen finns inte som 3D-modeller – bilderna visar trycket."}
              >
                {i3d ? "Produkterna i 3D" : "Produkterna"}
              </Rubrik>
              <div className="mt-3">
                <Produkter klubb={vald} />
              </div>
            </div>

            {draft ? (
              <div>
                <Rubrik om="Om texterna" info="Färdiga att lägga upp. Klubben får dem i mejlet och kan ändra så att de låter som den.">
                  Texterna
                </Rubrik>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Text kanal="Instagram" text={draft.texts.instagram} />
                  <Text kanal="Facebook" text={draft.texts.facebook} />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <a href={draft.filer.mejl} target="_blank" rel="noreferrer" className="nw-btn nw-btn-ghost">
                    Förhandsvisa mejlet
                  </a>
                  <a href={draft.filer.paket} className="nw-btn nw-btn-ghost">
                    Ladda ner paketet
                  </a>
                  <a href={`/intersport/${vald.clubId}`} target="_blank" rel="noreferrer" className="nw-btn nw-btn-ghost">
                    Öppna klubbens shop
                  </a>
                  {!draft.harAdress ? (
                    <span className="inline-flex items-center gap-2 text-[12.5px] text-[var(--nw-muted)]">
                      E-postadress saknas
                      <Info label="Om e-postadressen">Klubben har ingen e-postadress i registret, så mejlet går inte att skicka. Lägg till adressen under Utskick.</Info>
                    </span>
                  ) : draft.status === "skickat" ? (
                    <span className="text-[12.5px] text-[var(--nw-muted)]">Mejlet är skickat.</span>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="rounded-2xl bg-[var(--nw-soft)] p-4 text-[13.5px] text-[var(--nw-muted)]">Klubben har inget inlägg än.</p>
            )}
          </div>
        </section>
      ) : (
        <p className="rounded-2xl bg-[var(--nw-soft)] p-4 text-[13.5px] text-[var(--nw-muted)]">Designen har inga publicerade produkter i någon klubbshop.</p>
      )}
    </div>
  );
}
