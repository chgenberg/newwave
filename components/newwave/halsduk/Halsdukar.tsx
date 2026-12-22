"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { EditDialog, type ScarfEditResult } from "@/components/ScarfEdit";
import { useFar } from "@/components/newwave/Behorighet";
import { ClubLogo, useRegistryClubs } from "@/components/newwave/craft/WordmarkClubs";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { utanforPaketet } from "@/lib/halsduk/garn";
import type { SparadRad } from "@/lib/halsduk/lager";
import type { AgentHalsduk } from "@/lib/halsduk/sparad";
import type { ScarfIdea } from "@/lib/scarfRecipes";
import { type SavedDesign, savedDesigns } from "@/lib/scarfSaved";

const API = "/api/v1/craft/halsdukar";
const FLODET = "/newwave/craft/klubbkollektion";
const bild = (h: SparadRad, sida: "fram" | "bak") => `${API}/${h.id}/bild/${sida}?v=${h.version}`;
const klubbar = (n: number) => `${n} ${n === 1 ? "klubb" : "klubbar"}`;

async function skicka<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) }).catch(() => null);
  const json = (await res?.json().catch(() => ({}))) as T & { error?: string };
  if (!res?.ok) throw new Error(json?.error ?? "Det gick inte just nu. Försök igen.");
  return json;
}

const Fel = ({ text }: { text: string }) =>
  text ? (
    <p role="alert" className="m-fel">
      {text}
    </p>
  ) : null;

/** Halsduken på längden, som den blir stickad. */
function Remsa({ src, alt = "" }: { src: string; alt?: string }) {
  return (
    <span className="block rounded-[var(--m-r-sm)] bg-[var(--m-tint)] px-3 py-5">
      {/* eslint-disable-next-line @next/next/no-img-element -- halsdukens bild ritas av servern */}
      <img src={src} alt={alt} loading="lazy" className="block h-auto w-full" />
    </span>
  );
}

function Lage({ h }: { h: SparadRad }) {
  if (h.rapport && !h.rapport.ok) return <span className="m-marke m-rod">Går inte att sticka</span>;
  if (h.koppling?.gamla) return <span className="m-marke m-orange">Ändrad sedan publiceringen</span>;
  if (h.koppling?.klubbar) return <span className="m-marke m-gron">I {klubbar(h.koppling.klubbar)}</span>;
  return null;
}

type Paketet = { namn: string; garner: { hex: string }[] } | null;

/** Bolagets sparade halsdukar (krav U1 2.4): öppna, ändra, döp om, kopiera, ta bort, och lägg i klubbkollektionen. */
export function Halsdukar({ lista, paket, sku, generator, agent }: { lista: SparadRad[]; /** Färgpaketet som bolaget valt. */ paket: Paketet; /** Halsdukens artikelnummer i flödet. */ sku: string; generator: string; /** Halsduksagentens adress, där den finns. */ agent?: string }) {
  const far = useFar();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [vald, setVald] = useState<string | null>(null);
  const [andras, setAndras] = useState<{ rad: SparadRad; data: AgentHalsduk } | null>(null);
  const [ny, setNy] = useState(false);
  const ord = q.trim().toLocaleLowerCase("sv");
  const visas = ord ? lista.filter((h) => `${h.namn} ${h.klubbNamn}`.toLocaleLowerCase("sv").includes(ord)) : lista;
  const oppen = lista.find((h) => h.id === vald);
  return (
    <>
      <div className="m-verktyg">
        {lista.length > 8 ? (
          <label className="m-sok">
            <span className="sr-only">Sök halsduk</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sök halsduk eller klubb" />
          </label>
        ) : null}
        {far.redigera ? (
          <button type="button" className="m-knapp" onClick={() => setNy(true)}>
            Ny halsduk
          </button>
        ) : null}
      </div>
      {visas.length ? (
        <ul className="grid gap-[14px] md:grid-cols-2">
          {visas.map((h) => (
            <li key={h.id} className="min-w-0">
              <button type="button" onClick={() => setVald(h.id)} className="m-kort m-kort-lyft grid w-full gap-3 p-4 text-left" data-halsduk={h.id}>
                <Remsa src={bild(h, "fram")} />
                <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-1">
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{h.namn}</span>
                    <span className="m-dam block truncate">{h.klubbNamn}</span>
                  </span>
                  <Lage h={h} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-kort m-tomt">{ord ? "Ingen halsduk matchar sökningen." : "Inga halsdukar än."}</p>
      )}
      <Ruta titel={oppen?.namn ?? ""} oppen={Boolean(oppen)} onStang={() => setVald(null)} bred>
        {oppen ? (
          <Halsduken
            key={`${oppen.id} ${oppen.version}`}
            h={oppen}
            paket={paket}
            sku={sku}
            generator={generator}
            onBort={() => {
              setVald(null);
              router.refresh();
            }}
            onKopia={(id) => {
              setVald(id);
              router.refresh();
            }}
            onAndra={(data) => {
              setVald(null);
              setAndras({ rad: oppen, data });
            }}
          />
        ) : null}
      </Ruta>
      <Ruta titel="Ny halsduk" oppen={ny} onStang={() => setNy(false)}>
        <NyHalsduk sparade={lista.flatMap((h) => (h.kalla ? [h.kalla] : []))} generator={generator} agent={agent} />
      </Ruta>
      {andras ? (
        <Andra
          rad={andras.rad}
          data={andras.data}
          onKlar={() => {
            const { id } = andras.rad;
            setAndras(null);
            setVald(id);
            router.refresh();
          }}
          onStang={() => {
            setVald(andras.rad.id);
            setAndras(null);
          }}
        />
      ) : null}
    </>
  );
}

function Halsduken({ h, paket, sku, generator, onBort, onKopia, onAndra }: { h: SparadRad; paket: Paketet; sku: string; generator: string; onBort: () => void; onKopia: (id: string) => void; onAndra: (data: AgentHalsduk) => void }) {
  const far = useFar();
  const router = useRouter();
  const [namn, setNamn] = useState(h.namn);
  const [gor, setGor] = useState<string | null>(null);
  const [fel, setFel] = useState("");
  const [klart, setKlart] = useState("");
  const [bort, setBort] = useState(false);
  const kor = async (vad: string, f: () => Promise<void>) => {
    setGor(vad);
    setFel("");
    setKlart("");
    await f().catch((e) => setFel(e instanceof Error ? e.message : "Det gick inte just nu. Försök igen."));
    setGor(null);
  };
  const ok = h.rapport?.ok !== false;
  // En klubb ur registret är redan vald i flödet; en egen logga har ingen klubb där.
  const klubb = /^own:/.test(h.klubb) ? "" : h.klubb.replace(/^reg:/, "");
  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <Remsa src={bild(h, "fram")} alt="Framsidan" />
        <Remsa src={bild(h, "bak")} alt="Baksidan" />
      </div>
      {!ok ? (
        <p role="alert" className="rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-4 py-3 text-[13.5px] text-[var(--m-danger)]" data-stopp>
          <span className="font-bold">Går inte att sticka.</span> {h.rapport?.skal}
        </p>
      ) : null}
      <dl className="m-uppgifter">
        <div>
          <dt>Klubb</dt>
          <dd>{h.klubbNamn}</dd>
        </div>
        {h.rapport ? (
          <div>
            <dt>Garner</dt>
            <dd className="flex flex-wrap items-center gap-1.5">
              {h.rapport.garner.map((g) => (
                <span key={g.hex} title={g.hex} className="h-4 w-4 shrink-0 rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: g.hex }} />
              ))}
              <span className="sr-only">{h.rapport.garner.map((g) => g.hex).join(", ")}</span>
              <span className="m-dam">högst {h.rapport.garnerPerVarv} per varv</span>
              {paket && utanforPaketet(h.rapport.garner.map((g) => g.hex), paket.garner) ? <span className="m-marke m-orange">Inte i {paket.namn}</span> : null}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Ändrad</dt>
          <dd>
            {new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" }).format(new Date(h.updatedAt))}
            {h.andradAv ? ` · ${h.andradAv}` : ""}
          </dd>
        </div>
        {h.koppling?.klubbar ? (
          <div>
            <dt>Klubbshoppar</dt>
            <dd>{h.koppling.klubbar}</dd>
          </div>
        ) : null}
      </dl>
      <Fel text={fel} />
      {klart ? (
        <p role="status" className="text-[14px] font-semibold">
          {klart}
        </p>
      ) : null}
      <div className="grid gap-2.5">
        {far.redigera || far.publicera ? (
          <button
            type="button"
            className="m-knapp m-bred"
            disabled={Boolean(gor) || !ok}
            onClick={() =>
              kor("flodet", async () => {
                const { designId } = await skicka<{ designId: string }>(`${API}/${h.id}/koppla`, "POST", {});
                router.push(`${FLODET}?${new URLSearchParams({ design: designId, produkter: sku, ...(klubb ? { klubbar: klubb } : {}) })}`);
                // Sidan byts: knappen väntar tills dess.
                await new Promise((r) => setTimeout(r, 8000));
              })
            }
          >
            {gor === "flodet" ? "Öppnar…" : "Lägg i klubbkollektionen"}
          </button>
        ) : null}
        {h.koppling?.gamla && far.publicera && ok ? (
          <button
            type="button"
            className="m-knapp-tyst m-bred"
            disabled={Boolean(gor) || Boolean(far.hinder.shoppar)}
            title={far.hinder.shoppar ?? undefined}
            onClick={() =>
              kor("shopparna", async () => {
                const r = await skicka<{ klubbar: number; stoppade: number }>(`${API}/${h.id}/koppla`, "POST", { ersatt: true });
                setKlart(r.klubbar ? `Bytt hos ${klubbar(r.klubbar)}.` : "Inget byttes.");
                router.refresh();
              })
            }
          >
            {gor === "shopparna" ? "Byter…" : `Byt i shopparna (${klubbar(h.koppling.gamla)})`}
          </button>
        ) : null}
        <div className="flex flex-wrap gap-2.5 [&>*]:flex-1">
          {far.redigera ? (
            h.sort === "studio" ? (
              <Link href={`${generator}?id=${h.id}`} className="m-knapp-tyst">
                Ändra
              </Link>
            ) : (
              <button type="button" className="m-knapp-tyst" disabled={Boolean(gor)} onClick={() => kor("andra", async () => onAndra((await skicka<{ halsduk: { data: AgentHalsduk } }>(`${API}/${h.id}`, "GET")).halsduk.data))}>
                Ändra
              </button>
            )
          ) : null}
          <a href={`${API}/${h.id}/stickfiler`} className="m-knapp-tyst">
            Stickfiler
          </a>
          {far.redigera ? (
            <button type="button" className="m-knapp-tyst" disabled={Boolean(gor)} onClick={() => kor("kopia", async () => onKopia((await skicka<{ halsduk: SparadRad }>(API, "POST", { kopiera: h.id })).halsduk.id))}>
              {gor === "kopia" ? "Kopierar…" : "Kopiera"}
            </button>
          ) : null}
        </div>
      </div>
      {far.redigera ? (
        <>
          <form
            className="m-falt"
            onSubmit={(e) => {
              e.preventDefault();
              void kor("namn", async () => {
                await skicka(`${API}/${h.id}`, "PATCH", { namn });
                router.refresh();
              });
            }}
          >
            <label htmlFor="halsduk-namn">Namn</label>
            <div className="flex gap-2.5">
              <input id="halsduk-namn" value={namn} maxLength={60} required onChange={(e) => setNamn(e.target.value)} className="min-w-0 flex-1" />
              <button className="m-knapp-tyst" disabled={Boolean(gor) || !namn.trim() || namn.trim() === h.namn}>
                {gor === "namn" ? "Sparar…" : "Byt namn"}
              </button>
            </div>
          </form>
          {bort ? (
            <div className="grid gap-2.5">
              <p className="text-[14px] font-semibold">Ta bort halsduken?{h.koppling?.klubbar ? ` Den ligger kvar i shopparna hos ${klubbar(h.koppling.klubbar)}.` : ""}</p>
              <div className="flex gap-2.5 [&>*]:flex-1">
                <button type="button" className="m-knapp-tyst" onClick={() => setBort(false)}>
                  Avbryt
                </button>
                <button type="button" className="m-knapp-tyst m-fara" disabled={Boolean(gor)} onClick={() => kor("bort", async () => (await skicka(`${API}/${h.id}`, "DELETE"), onBort()))}>
                  Ta bort
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="m-knapp-tyst m-fara m-bred" onClick={() => setBort(true)}>
              Ta bort
            </button>
          )}
        </>
      ) : null}
    </div>
  );
}

/** Agentens egen ruta för texterna, färgerna, fotot och namnteckningarna. Sparas som halsdukens nästa version. */
function Andra({ rad, data, onKlar, onStang }: { rad: SparadRad; data: AgentHalsduk; onKlar: () => void; onStang: () => void }) {
  const [idea, setIdea] = useState<ScarfIdea>(data.idea);
  const [foto, setFoto] = useState(data.photoFile ?? null);
  const [omgang, setOmgang] = useState(0);
  const [lage, setLage] = useState<{ sparar: boolean; fel: string }>({ sparar: false, fel: "" });
  const spara = async (r: ScarfEditResult<ScarfIdea>) => {
    setLage({ sparar: true, fel: "" });
    // Namnteckningarna som redan är ritade står kvar tills nya ritas eller namnen ändras.
    const sammaNamn = r.idea.roster.join("\n") === data.idea.roster.join("\n");
    const signFile = r.signFile ?? (sammaNamn ? (data.signFile ?? null) : null);
    try {
      await skicka(`${API}/${rad.id}`, "PATCH", { version: rad.version, halsduk: { ...data, idea: r.idea, photoFile: r.photoFile, signFile } });
      onKlar();
    } catch (e) {
      setIdea(r.idea);
      setFoto(r.photoFile);
      setOmgang((n) => n + 1);
      setLage({ sparar: false, fel: e instanceof Error ? e.message : "Kunde inte spara halsduken." });
    }
  };
  return (
    <>
      {lage.sparar ? null : <EditDialog key={omgang} title={rad.namn} idea={idea} photoFile={foto} strokes={[]} canAsk={false} uppladdning={`${API}/filer`} swatches={rad.rapport?.garner.map((g) => g.hex) ?? []} onSave={(r) => void spara(r)} onClose={onStang} />}
      {lage.sparar || lage.fel ? (
        <p className="m-besked" role={lage.fel ? "alert" : "status"}>
          {lage.fel || "Stickar om halsduken…"}
        </p>
      ) : null}
    </>
  );
}

/** En ny halsduk: ritad i generatorn för en klubb, eller hämtad ur halsduksagentens lista i den här webbläsaren. */
function NyHalsduk({ sparade, generator, agent }: { sparade: string[]; generator: string; agent?: string }) {
  const router = useRouter();
  const { text, setText, page } = useRegistryClubs();
  const [egna, setEgna] = useState<SavedDesign[] | null>(null);
  const [klara, setKlara] = useState<string[]>(sparade);
  const [gor, setGor] = useState<string | null>(null);
  const [fel, setFel] = useState("");
  useEffect(() => {
    let galler = true;
    savedDesigns().then((l) => galler && setEgna(l), () => galler && setEgna([]));
    return () => {
      galler = false;
    };
  }, []);
  const spara = async (d: SavedDesign) => {
    setGor(d.id);
    setFel("");
    try {
      const { clubId, idea, artFile, photoFile, signFile } = d.download;
      await skicka(API, "POST", { namn: `${d.title}`.slice(0, 60), halsduk: { sort: "agent", klubb: clubId, idea, artFile, photoFile, signFile, kalla: d.id } });
      setKlara((l) => [...l, d.id]);
      router.refresh();
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Kunde inte spara halsduken.");
    } finally {
      setGor(null);
    }
  };
  return (
    <div className="grid gap-7">
      {egna?.length ? (
        <section className="grid gap-3">
          <h3 className="m-oga-utan">Ur halsduksagenten</h3>
          <ul className="m-kort m-lista max-h-[44vh] overflow-y-auto">
            {egna.map((d) => (
              <li key={d.id} className="m-rad grid-cols-[72px_minmax(0,1fr)_auto]">
                {/* eslint-disable-next-line @next/next/no-img-element -- bilden ligger i webbläsaren */}
                <img src={d.info.images.front} alt="" className="block h-auto w-full" />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{d.title}</span>
                  <span className="m-dam block truncate">{d.club.name}</span>
                </span>
                {klara.includes(d.id) ? (
                  <span className="m-marke m-gron">Sparad</span>
                ) : (
                  <button type="button" className="m-knapp m-liten" disabled={Boolean(gor)} onClick={() => void spara(d)}>
                    {gor === d.id ? "Sparar…" : "Spara"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <Fel text={fel} />
        </section>
      ) : null}
      {agent ? (
        <a href={agent} target="_blank" rel="noreferrer" className="m-knapp-tyst m-bred">
          Öppna halsduksagenten
        </a>
      ) : null}
      <section className="grid gap-3">
        <h3 className="m-oga-utan">Rita i generatorn</h3>
        <label className="m-sok w-full">
          <span className="sr-only">Sök klubb</span>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Sök klubb eller ort" />
        </label>
        <ul className="m-kort m-lista max-h-[44vh] overflow-y-auto">
          {(page?.items ?? []).slice(0, 30).map((c) => (
            <li key={c.id}>
              <Link href={`${generator}?klubb=${encodeURIComponent(c.id)}`} className="m-rad m-rad-klick min-h-[52px] grid-cols-[32px_minmax(0,1fr)]">
                <ClubLogo club={c} className="h-8 w-8 rounded-[7px] p-1" />
                <span className="truncate font-semibold">{c.name}</span>
              </Link>
            </li>
          ))}
          {!page ? <li className="m-tomt">Hämtar klubbar…</li> : page.total ? null : <li className="m-tomt">Ingen klubb hittades.</li>}
        </ul>
      </section>
    </div>
  );
}
