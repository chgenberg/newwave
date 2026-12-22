"use client";

import { useState, useTransition } from "react";
import { Ruta, useStangRuta } from "@/components/newwave/mall/Ruta";
import { type Regel, regelText } from "@/lib/egna/typer";
import { aterstallRegeln, bortKategori, nyKategori, sparaRegeln, type Svar } from "../egna/actions";

const STATUS = { forslag: ["Vårt förslag", "m-orange"], andrad: ["Ändrad, inte bekräftad", "m-orange"], bekraftad: ["Bekräftad av New Wave", "m-gron"] } as const;
const tal = (s: string) => Number(s.trim().replace(",", ".") || NaN);

function Besked({ svar, onOk }: { svar: Svar; onOk: () => void }) {
  if (!svar) return null;
  return (
    <div role={"fel" in svar ? "alert" : "status"} className="m-besked">
      {"fel" in svar ? svar.fel : svar.ok}
      <button type="button" onClick={onOk}>
        OK
      </button>
    </div>
  );
}

type RadProps = { teknik: string; namn: string; kategori: string; kategorinamn: string; regel: Regel; status: keyof typeof STATUS; kategorier: { id: string; namn: string }[] };

/** En tekniks regel. Värdena ändras i rutan; där går det också att ge en kategori egna värden. */
export function Regelrad(p: RadProps) {
  const [text, farg] = STATUS[p.status];
  return (
    <li className="m-rad grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_auto]" data-regel={`${p.teknik}${p.kategori ? `:${p.kategori}` : ""}`}>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{p.kategorinamn ? `${p.namn} · ${p.kategorinamn}` : p.namn}</span>
        <span className="m-dam block">{regelText(p.regel)}</span>
      </span>
      <span className={`m-marke ${farg} max-sm:col-start-1 max-sm:row-start-2 max-sm:justify-self-start`}>{text}</span>
      <Ruta knapp={{ label: "Ändra", className: "m-knapp-tyst m-liten max-sm:row-span-2 max-sm:row-start-1 max-sm:col-start-2" }} titel={p.namn}>
        <RegelForm {...p} />
      </Ruta>
    </li>
  );
}

function RegelForm({ teknik, kategori, regel, status, kategorier }: RadProps) {
  const stang = useStangRuta();
  const [galler, setGaller] = useState(kategori);
  const [v, setV] = useState({ minLinjeMm: String(regel.minLinjeMm).replace(".", ","), minTextMm: String(regel.minTextMm).replace(".", ","), maxFarger: String(regel.maxFarger), maxBreddMm: String(regel.maxBreddMm), maxHojdMm: String(regel.maxHojdMm) });
  const [enfargat, setEnfargat] = useState(regel.enfargat);
  const [bekraftad, setBekraftad] = useState(status === "bekraftad");
  const [svar, setSvar] = useState<Svar>(null);
  const [vantar, starta] = useTransition();
  const falt = (id: keyof typeof v, namn: string) => (
    <div className="m-falt">
      <label htmlFor={`r-${id}`}>{namn}</label>
      <input id={`r-${id}`} inputMode="decimal" value={v[id]} onChange={(e) => setV((x) => ({ ...x, [id]: e.target.value }))} />
    </div>
  );
  const gor = (f: () => Promise<Svar>) =>
    starta(async () => {
      const r = await f().catch(() => ({ fel: "Kunde inte spara." }) as Svar);
      if (r && "ok" in r) stang();
      else setSvar(r);
    });
  return (
    <div className="mt-5 grid gap-5">
      <div className="m-falt">
        <label htmlFor="r-galler">Gäller</label>
        <select id="r-galler" value={galler} disabled={Boolean(kategori)} onChange={(e) => setGaller(e.target.value)}>
          <option value="">Alla kategorier</option>
          {kategorier.map((k) => (
            <option key={k.id} value={k.id}>
              Bara {k.namn.toLocaleLowerCase("sv")}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {falt("minLinjeMm", "Minsta linje, mm")}
        {falt("minTextMm", "Minsta text, mm")}
        {falt("maxBreddMm", "Högsta bredd, mm")}
        {falt("maxHojdMm", "Högsta höjd, mm")}
      </div>
      {/* En gravyr har ingen färg, och ett vävt emblem har alltid minst två (bottnen och kanten): där finns inget att välja. */}
      {teknik === "gravyr" || teknik === "vavt" ? null : (
        <label className="flex items-center justify-between gap-3 text-[14px]">
          En färg
          <button type="button" role="switch" aria-checked={enfargat} aria-label="En färg" className="m-brytare" onClick={() => setEnfargat(!enfargat)} />
        </label>
      )}
      {enfargat ? null : falt("maxFarger", "Högsta antal färger (0 = alla)")}
      <label className="flex items-center justify-between gap-3 text-[14px]">
        Bekräftad av New Wave
        <button type="button" role="switch" aria-checked={bekraftad} aria-label="Bekräftad av New Wave" className="m-brytare" onClick={() => setBekraftad(!bekraftad)} />
      </label>
      {svar && "fel" in svar ? (
        <p role="alert" className="m-fel">
          {svar.fel}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="m-knapp"
          disabled={vantar}
          onClick={() => gor(() => sparaRegeln(galler, teknik, { minLinjeMm: tal(v.minLinjeMm), minTextMm: tal(v.minTextMm), maxFarger: enfargat ? 1 : tal(v.maxFarger), enfargat, maxBreddMm: tal(v.maxBreddMm), maxHojdMm: tal(v.maxHojdMm) }, bekraftad))}
        >
          {vantar ? "Sparar…" : "Spara"}
        </button>
        {status !== "forslag" && galler === kategori ? (
          <button type="button" className="m-knapp-tyst" disabled={vantar} onClick={() => gor(() => aterstallRegeln(kategori, teknik))}>
            {kategori ? "Ta bort" : "Tillbaka till vårt förslag"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function Kategorirad({ id, namn, rad, grupp, antal, egen }: { id: string; namn: string; rad: string; grupp: string; antal: number; egen: boolean }) {
  const [svar, setSvar] = useState<Svar>(null);
  const [vantar, starta] = useTransition();
  return (
    <li className="m-rad grid-cols-[minmax(0,1fr)_auto_auto]" data-kategori={namn}>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{namn}</span>
        <span className="m-dam block truncate">{rad}</span>
      </span>
      <span className="m-marke m-gra">{grupp}</span>
      {egen && !antal ? (
        <button type="button" className="m-knapp-tyst m-liten m-fara" disabled={vantar} onClick={() => confirm(`Ta bort ${namn}?`) && starta(async () => setSvar(await bortKategori(id).catch(() => ({ fel: "Kunde inte ta bort." }) as Svar)))}>
          Ta bort
        </button>
      ) : (
        <span className="m-antal">{antal}</span>
      )}
      <Besked svar={svar} onOk={() => setSvar(null)} />
    </li>
  );
}

export function NyKategori(p: { grupper: { id: string; namn: string }[]; tekniker: { id: string; namn: string }[] }) {
  return (
    <Ruta knapp={{ label: "Ny kategori", className: "m-knapp" }} titel="Ny kategori">
      <KategoriForm {...p} />
    </Ruta>
  );
}

function KategoriForm({ grupper, tekniker }: { grupper: { id: string; namn: string }[]; tekniker: { id: string; namn: string }[] }) {
  const stang = useStangRuta();
  const [namn, setNamn] = useState("");
  const [grupp, setGrupp] = useState(grupper[0].id);
  const [valda, setValda] = useState<string[]>([]);
  const [svar, setSvar] = useState<Svar>(null);
  const [vantar, starta] = useTransition();
  return (
    <form
      className="mt-5 grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        starta(async () => {
          const r = await nyKategori({ namn, grupp, tekniker: valda }).catch(() => ({ fel: "Kunde inte spara." }) as Svar);
          if (r && "ok" in r) stang();
          else setSvar(r);
        });
      }}
    >
      <div className="m-falt">
        <label htmlFor="k-namn">Namn</label>
        <input id="k-namn" value={namn} maxLength={40} onChange={(e) => setNamn(e.target.value)} />
      </div>
      <div className="m-falt">
        <label htmlFor="k-grupp">Visas i översikten under</label>
        <select id="k-grupp" value={grupp} onChange={(e) => setGrupp(e.target.value)}>
          {grupper.map((g) => (
            <option key={g.id} value={g.id}>
              {g.namn}
            </option>
          ))}
        </select>
      </div>
      <div className="m-falt">
        <span className="m-falt-namn">Tekniker</span>
        <div className="m-val">
          {tekniker.map((t) => (
            <button key={t.id} type="button" aria-pressed={valda.includes(t.id)} onClick={() => setValda((x) => (x.includes(t.id) ? x.filter((i) => i !== t.id) : [...x, t.id]))}>
              {t.namn}
            </button>
          ))}
        </div>
      </div>
      {svar && "fel" in svar ? (
        <p role="alert" className="m-fel">
          {svar.fel}
        </p>
      ) : null}
      <button type="submit" className="m-knapp justify-self-start" disabled={vantar}>
        {vantar ? "Sparar…" : "Lägg till"}
      </button>
    </form>
  );
}
