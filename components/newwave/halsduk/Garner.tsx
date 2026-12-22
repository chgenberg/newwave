"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { type HalsdukSvar, lasGarnfil, raderaGarnpaket, raderaHalsduksniva, sparaGarnpaket, sparaGarnval, sparaHalsduksniva } from "@/app/newwave/craft/bolag/halsduk";
import { Kryss, Ruta, useStangRuta } from "@/components/newwave/mall/Ruta";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import { LISTFIL_FOR_STOR, LISTFIL_MAX } from "@/lib/b2b/listgrans";
import { INGAR, INGAR_NAMN, type Ingar, type Niva, type Paket } from "@/lib/halsduk/garn";

const NERE = { fel: "Det gick inte just nu. Försök igen." };
const Fel = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="m-fel">
      {text}
    </p>
  ) : null;

/** Kör en ändring från en ruta: felet står kvar i rutan, annars stängs den och sidan läses om. */
function useAndring() {
  const router = useRouter();
  const stang = useStangRuta();
  const [fel, setFel] = useState<string | null>(null);
  const [vantar, start] = useTransition();
  const kor = (gor: () => Promise<HalsdukSvar>) =>
    start(async () => {
      setFel(null);
      const r = await gor().catch(() => NERE);
      if ("fel" in r) return setFel(r.fel);
      stang();
      router.refresh();
    });
  return { kor, fel, setFel, vantar };
}

const Prov = ({ hex }: { hex: string }) => <span className="h-5 w-5 shrink-0 rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: hex }} aria-hidden />;

/** Färgpaketet och nivån som gäller för nya halsdukar. Sparas direkt. */
export function Garnval({ paket, nivaer, val }: { paket: Paket[]; nivaer: Niva[]; val: { paket: string | null; niva: string | null } }) {
  const router = useRouter();
  const [v, setV] = useState(val);
  const [fel, setFel] = useState<string | null>(null);
  const [vantar, start] = useTransition();
  const niva = nivaer.find((n) => n.id === v.niva);
  const valbara = niva?.paket.length ? paket.filter((p) => niva.paket.includes(p.id)) : paket;
  const satt = (nytt: { paket: string | null; niva: string | null }) => {
    const n = nivaer.find((x) => x.id === nytt.niva);
    // En nivå med egna färgpaket stickas i ett av dem.
    const p = n?.paket.length && !n.paket.includes(nytt.paket ?? "") ? (paket.find((x) => n.paket.includes(x.id))?.id ?? null) : nytt.paket;
    const fore = v;
    setV({ paket: p, niva: nytt.niva });
    setFel(null);
    start(async () => {
      const r = await sparaGarnval({ paket: p, niva: nytt.niva }).catch(() => NERE);
      if ("fel" in r) {
        setFel(r.fel);
        setV(fore);
      } else router.refresh();
    });
  };
  if (!paket.length && !nivaer.length) return null;
  return (
    <Kort rubrik="Nya halsdukar">
      <div className="grid gap-5 px-6 pb-6 pt-1 sm:grid-cols-2">
        <div className="m-falt min-w-0">
          <label htmlFor="garnval-paket">Färgpaket</label>
          <select id="garnval-paket" value={v.paket ?? ""} disabled={vantar} onChange={(e) => satt({ ...v, paket: e.target.value || null })}>
            {niva?.paket.length ? null : <option value="">Klubbens egna färger</option>}
            {valbara.map((p) => (
              <option key={p.id} value={p.id}>
                {p.namn}
              </option>
            ))}
          </select>
        </div>
        {nivaer.length ? (
          <div className="m-falt min-w-0">
            <label htmlFor="garnval-niva">Nivå</label>
            <select id="garnval-niva" value={v.niva ?? ""} disabled={vantar} onChange={(e) => satt({ ...v, niva: e.target.value || null })}>
              <option value="">Ingen</option>
              {nivaer.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.namn}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <Fel text={fel} />
      </div>
    </Kort>
  );
}

type Rad = { nr: number; namn: string; kod: string; hex: string };

function PaketForm({ paket }: { paket?: Paket }) {
  const { kor, fel, setFel, vantar } = useAndring();
  const nr = useRef(paket?.garner.length ?? 0);
  const rad = (g: { namn: string; kod: string; hex: string }): Rad => ({ nr: nr.current++, ...g });
  const [namn, setNamn] = useState(paket?.namn ?? "");
  const [garner, setGarner] = useState<Rad[]>(() => (paket?.garner ?? []).map((g, i) => ({ nr: i, ...g })));
  const [perHalsduk, setPerHalsduk] = useState(String(paket?.perHalsduk ?? ""));
  const [perVarv, setPerVarv] = useState(String(paket?.perVarv ?? ""));
  const [inlast, setInlast] = useState<string | null>(null);
  const [laser, setLaser] = useState(false);
  const [bort, setBort] = useState(false);
  const satt = (i: number, d: Partial<Rad>) => setGarner((l) => l.map((g, k) => (k === i ? { ...g, ...d } : g)));

  const las = async (form: FormData) => {
    const fil = form.get("fil");
    if (fil instanceof File && fil.size > LISTFIL_MAX) return setFel(LISTFIL_FOR_STOR);
    setLaser(true);
    setFel(null);
    const r = await lasGarnfil(form).catch(() => NERE);
    setLaser(false);
    if ("fel" in r) return setFel(r.fel);
    setGarner((l) => {
      const finns = new Set(l.map((g) => g.hex.toUpperCase()));
      return [...l.filter((g) => g.namn || g.hex), ...r.garner.filter((g) => !finns.has(g.hex)).map(rad)];
    });
    setInlast(`${r.garner.length} ${r.garner.length === 1 ? "garn inläst" : "garner inlästa"}${r.utan.length ? `, ${r.utan.length} ${r.utan.length === 1 ? "rad" : "rader"} utan färg: ${r.utan.slice(0, 3).join(" · ")}${r.utan.length > 3 ? " …" : ""}` : ""}.`);
  };

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        kor(() => sparaGarnpaket({ id: paket?.id, namn, garner: garner.map(({ namn: n, kod, hex }) => ({ namn: n, kod, hex })), ...(perHalsduk ? { perHalsduk: Number(perHalsduk) } : {}), ...(perVarv ? { perVarv: Number(perVarv) } : {}) }));
      }}
    >
      <div className="m-falt">
        <label htmlFor="paket-namn">Namn</label>
        <input id="paket-namn" value={namn} onChange={(e) => setNamn(e.target.value)} maxLength={60} required />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="m-falt">
          <label htmlFor="paket-halsduk">Garner per halsduk</label>
          <input id="paket-halsduk" value={perHalsduk} onChange={(e) => setPerHalsduk(e.target.value.replace(/\D/g, "").slice(0, 1))} inputMode="numeric" placeholder="7" />
        </div>
        <div className="m-falt">
          <label htmlFor="paket-varv">Garner per varv</label>
          <input id="paket-varv" value={perVarv} onChange={(e) => setPerVarv(e.target.value.replace(/\D/g, "").slice(0, 1))} inputMode="numeric" placeholder="4" />
        </div>
      </div>
      <div className="m-falt">
        <span className="m-falt-namn">Garner{garner.length ? ` · ${garner.length}` : ""}</span>
        {garner.length ? (
          <ul className="grid gap-2">
            {garner.map((g, i) => (
              <li key={g.nr} className="grid grid-cols-[36px_minmax(0,1fr)_84px_36px] items-center gap-2 sm:grid-cols-[36px_minmax(0,1fr)_110px_110px_36px]">
                <input type="color" aria-label={`Färg för garn ${i + 1}`} value={/^#[0-9A-Fa-f]{6}$/.test(g.hex) ? g.hex : "#ffffff"} onChange={(e) => satt(i, { hex: e.target.value.toUpperCase() })} className="!h-9 !min-h-9 !w-9 cursor-pointer !rounded-full !p-0.5" />
                <input aria-label={`Namn på garn ${i + 1}`} value={g.namn} onChange={(e) => satt(i, { namn: e.target.value })} placeholder="Namn" maxLength={60} />
                <input aria-label={`Kod för garn ${i + 1}`} value={g.kod} onChange={(e) => satt(i, { kod: e.target.value })} placeholder="Kod" maxLength={30} className="!px-3" />
                <input aria-label={`Hex för garn ${i + 1}`} value={g.hex} onChange={(e) => satt(i, { hex: e.target.value })} placeholder="#000000" maxLength={7} className="col-start-2 !px-3 font-[family-name:var(--m-mono)] !text-[13px] sm:col-start-auto" />
                <button type="button" className="m-rund m-kryss col-start-4 row-start-1 sm:col-start-auto sm:row-start-auto" aria-label={`Ta bort garn ${i + 1}`} onClick={() => setGarner((l) => l.filter((_, k) => k !== i))}>
                  <Kryss />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button type="button" className="m-knapp-tyst m-liten" onClick={() => setGarner((l) => [...l, rad({ namn: "", kod: "", hex: "" })])}>
            Lägg till garn
          </button>
          <label className="m-knapp-tyst m-liten cursor-pointer" aria-busy={laser}>
            {laser ? "Läser…" : "Läs in Excel eller CSV"}
            <input
              type="file"
              className="sr-only"
              accept=".xlsx,.csv,.txt,.tsv"
              disabled={laser}
              onChange={(e) => {
                const fil = e.target.files?.[0];
                e.target.value = "";
                if (!fil) return;
                const form = new FormData();
                form.set("fil", fil);
                void las(form);
              }}
            />
          </label>
        </div>
        {inlast ? (
          <p role="status" className="m-dam">
            {inlast}
          </p>
        ) : null}
      </div>
      <Fel text={fel} />
      <div className="grid gap-2">
        <button type="submit" className="m-knapp m-bred" disabled={vantar || laser}>
          {vantar ? "Sparar…" : "Spara"}
        </button>
        {paket ? (
          bort ? (
            <button type="button" className="m-knapp-tyst m-fara m-bred" disabled={vantar} onClick={() => kor(() => raderaGarnpaket(paket.id))}>
              Ja, ta bort {paket.namn}
            </button>
          ) : (
            <button type="button" className="m-knapp-tyst m-bred" disabled={vantar} onClick={() => setBort(true)}>
              Ta bort
            </button>
          )
        ) : null}
      </div>
    </form>
  );
}

/** Bolagets färgpaket: garnerna halsduken får stickas i. */
export function Fargpaket({ paket }: { paket: Paket[] }) {
  return (
    <Kort
      rubrik="Färgpaket"
      slut={
        <Ruta knapp={{ label: "Nytt färgpaket", className: "m-knapp m-liten" }} titel="Nytt färgpaket" bred>
          <PaketForm />
        </Ruta>
      }
    >
      {paket.length ? (
        <ul>
          {paket.map((p) => (
            <li key={p.id} className="m-rad grid-cols-[minmax(0,1fr)_auto]" data-paket={p.id}>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{p.namn}</span>
                <span className="m-dam block md:truncate">
                  {p.garner.length} garner · högst {p.perHalsduk} per halsduk och {p.perVarv} per varv
                </span>
                <span className="mt-1.5 flex flex-wrap gap-1">
                  {p.garner.slice(0, 24).map((g) => (
                    <Prov key={g.hex} hex={g.hex} />
                  ))}
                </span>
              </span>
              <Ruta knapp={{ label: "Ändra", className: "m-knapp-tyst m-liten", aria: `Ändra ${p.namn}` }} titel={p.namn} bred>
                <PaketForm key={`${p.id}.${p.version}`} paket={p} />
              </Ruta>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-tomt">Inga färgpaket än.</p>
      )}
    </Kort>
  );
}

function Kryssruta({ pa, onAndra, children }: { pa: boolean; onAndra: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-3 text-[14.5px]">
      <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--m-ink)]" checked={pa} onChange={(e) => onAndra(e.target.checked)} />
      {children}
    </label>
  );
}

function NivaForm({ niva, paket }: { niva?: Niva; paket: Paket[] }) {
  const { kor, fel, vantar } = useAndring();
  const [namn, setNamn] = useState(niva?.namn ?? "");
  const [ingar, setIngar] = useState<Ingar[]>(niva?.ingar ?? []);
  const [med, setMed] = useState<string[]>(niva?.paket ?? []);
  const [bort, setBort] = useState(false);
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        kor(() => sparaHalsduksniva({ id: niva?.id, namn, ingar, paket: med }));
      }}
    >
      <div className="m-falt">
        <label htmlFor="niva-namn">Namn</label>
        <input id="niva-namn" value={namn} onChange={(e) => setNamn(e.target.value)} maxLength={40} required />
      </div>
      <div className="m-falt">
        <span className="m-falt-namn">Ingår</span>
        <Kryssruta pa onAndra={() => {}}>
          Klubbens namn, färger och märke
        </Kryssruta>
        {INGAR.map((i) => (
          <Kryssruta key={i} pa={ingar.includes(i)} onAndra={(v) => setIngar((l) => (v ? [...l, i] : l.filter((x) => x !== i)))}>
            {INGAR_NAMN[i]}
          </Kryssruta>
        ))}
      </div>
      {paket.length ? (
        <div className="m-falt">
          <span className="m-falt-namn">Färgpaket</span>
          <Kryssruta pa={!med.length} onAndra={() => setMed([])}>
            Alla
          </Kryssruta>
          {paket.map((p) => (
            <Kryssruta key={p.id} pa={med.includes(p.id)} onAndra={(v) => setMed((l) => (v ? [...l, p.id] : l.filter((x) => x !== p.id)))}>
              {p.namn}
            </Kryssruta>
          ))}
        </div>
      ) : null}
      <Fel text={fel} />
      <div className="grid gap-2">
        <button type="submit" className="m-knapp m-bred" disabled={vantar}>
          {vantar ? "Sparar…" : "Spara"}
        </button>
        {niva ? (
          <button type="button" className={`m-knapp-tyst m-bred ${bort ? "m-fara" : ""}`} disabled={vantar} onClick={() => (bort ? kor(() => raderaHalsduksniva(niva.id)) : setBort(true))}>
            {bort ? `Ja, ta bort ${niva.namn}` : "Ta bort"}
          </button>
        ) : null}
      </div>
    </form>
  );
}

/** Komplexitetsnivåerna: vad som ingår i var och en, och vilka färgpaket som hör till. */
export function Nivaer({ nivaer, paket }: { nivaer: Niva[]; paket: Paket[] }) {
  return (
    <Kort
      rubrik="Nivåer"
      slut={
        <Ruta knapp={{ label: "Ny nivå", className: "m-knapp-tyst m-liten" }} titel="Ny nivå" bred>
          <NivaForm paket={paket} />
        </Ruta>
      }
    >
      {nivaer.length ? (
        <ul>
          {nivaer.map((n) => (
            <li key={n.id} className="m-rad grid-cols-[minmax(0,1fr)_auto]" data-niva={n.id}>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{n.namn}</span>
                <span className="m-dam block md:truncate">
                  {["Klubbens märke", ...n.ingar.map((i) => INGAR_NAMN[i])].join(", ")} · {n.paket.length ? paket.filter((p) => n.paket.includes(p.id)).map((p) => p.namn).join(", ") || "inget färgpaket kvar" : "alla färgpaket"}
                </span>
              </span>
              <Ruta knapp={{ label: "Ändra", className: "m-knapp-tyst m-liten", aria: `Ändra ${n.namn}` }} titel={n.namn} bred>
                <NivaForm key={JSON.stringify(n)} niva={n} paket={paket} />
              </Ruta>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-tomt">Inga nivåer än.</p>
      )}
    </Kort>
  );
}
