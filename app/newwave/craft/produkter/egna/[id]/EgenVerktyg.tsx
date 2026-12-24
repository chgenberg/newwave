"use client";

/* eslint-disable @next/next/no-img-element -- produktens egna foton */
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { type EgenFarg, type EgenProdukt, type EgenProduktData, type EgenVy, type EgenYta, type EgetFoto, FORM_NAMN, formerFor, MOTIV, MOTIV_NAMN, type Produktkategori, type Regel, regelText, type Ruta, stickas, type Teknik, TEKNIK_NAMN, VY_NAMN, VYER } from "@/lib/egna/typer";
import { doljProdukt, sparaProdukt, type Svar, taBortProdukt } from "../actions";

const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
const kl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const YTNAMN: Record<EgenVy, string> = { fram: "Framsidan", bak: "Baksidan", sida: "Sidan" };
const HEL: Ruta = { x: 0, y: 0, w: 1, h: 1 };
const fotoUrl = (id: string, s: number) => `/api/v1/craft/egna/foto/${id}?s=${s}`;
const tal = (s: string) => Number(s.replace(",", "."));

/** Rutan med samma form som måttet i mm, i andelar av produktens ruta: bredden styr, och den ryms alltid på produkten. */
function iForm(y: Ruta, mm: { breddMm: number; hojdMm: number }, produkt: Ruta): Ruta {
  const prop = ((mm.hojdMm || 1) / (mm.breddMm || 1)) * (produkt.w / produkt.h);
  const w = kl(y.w, 0.02, Math.min(1, 1 / prop));
  const h = w * prop;
  return { x: r4(kl(y.x, 0, 1 - w)), y: r4(kl(y.y, 0, 1 - h)), w: r4(w), h: r4(h) };
}

/** Lägger in och ändrar en egen produkt. Ytorna ritas på fotot; måttet i mm bestämmer formen och trycks i den storleken. */
export function EgenVerktyg({ produkt, kategorier, regler, hos, oga }: { produkt: EgenProdukt | null; kategorier: Produktkategori[]; regler: Record<string, Partial<Record<Teknik, Regel>>>; hos: { klubbprodukter: number; ordrar: number } | null; oga: React.ReactNode }) {
  const router = useRouter();
  const d = produkt?.data;
  const [namn, setNamn] = useState(d?.namn ?? "");
  const [sku, setSku] = useState(produkt?.sku ?? "");
  const [kategori, setKategori] = useState(d?.kategori ?? kategorier[0].id);
  const [pris, setPris] = useState(d?.prisKr ? String(d.prisKr) : "");
  const [storlekar, setStorlekar] = useState((d?.storlekar ?? ["One size"]).join(", "));
  const [farger, setFarger] = useState<EgenFarg[]>(d?.farger.length ? d.farger : [{ namn: "", hex: "#111111", foton: {} }]);
  const [ytor, setYtor] = useState<EgenYta[]>(d?.ytor ?? []);
  const [fi, setFi] = useState(0);
  const [vy, setVy] = useState<EgenVy>("fram");
  const [vald, setVald] = useState<string | null>(d?.ytor[0]?.id ?? null);
  const [dold, setDold] = useState(Boolean(produkt?.dold));
  const [vantar, setVantar] = useState<"" | "sparar" | "foto">("");
  const [besked, setBesked] = useState<Svar>(null);

  const kat = kategorier.find((k) => k.id === kategori) ?? kategorier[0];
  const stickad = stickas(kat);
  const farg = farger[fi] ?? farger[0];
  const foto = farg?.foton[vy];
  const ruta = foto?.ruta ?? HEL;
  const iVyn = ytor.filter((y) => y.vy === vy);
  const y = ytor.find((x) => x.id === vald) ?? null;
  const regel = y && regler[kat.id]?.[y.teknik];

  const andraFarg = (i: number, n: Partial<EgenFarg>) => setFarger((fs) => fs.map((f, k) => (k === i ? { ...f, ...n } : f)));
  const andraYta = (id: string, n: Partial<EgenYta>) => setYtor((ys) => ys.map((x) => (x.id === id ? { ...x, ...n } : x)));

  function bytKategori(id: string) {
    setKategori(id);
    const ny = kategorier.find((k) => k.id === id)!;
    if (stickas(ny)) return;
    // Tekniker som kategorin inte har byts till dess första.
    setYtor((ys) => ys.map((x) => (ny.tekniker.includes(x.teknik) ? x : { ...x, teknik: ny.tekniker[0], form: formerFor(ny.tekniker[0])[0] })));
  }

  async function laddaUpp(fil: File | undefined) {
    if (!fil) return;
    setVantar("foto");
    const form = new FormData();
    form.set("fil", fil);
    const svar = await fetch("/api/v1/craft/egna/foto", { method: "POST", body: form })
      .then(async (r) => (await r.json()) as { foto?: EgetFoto; error?: string })
      .catch(() => ({ error: "Fotot gick inte att ladda upp." }) as { foto?: EgetFoto; error?: string });
    setVantar("");
    const nytt = svar.foto;
    if (!nytt) return setBesked({ fel: svar.error ?? "Fotot gick inte att ladda upp." });
    setBesked(null);
    setFarger((fs) => fs.map((f, k) => (k === fi ? { ...f, foton: { ...f.foton, [vy]: nytt } } : f)));
    // Ytor som ritades innan fotot byttes behåller sin form i mm.
    if (fi === 0) setYtor((ys) => ys.map((x) => (x.vy === vy ? { ...x, ...iForm(x, x, nytt.ruta) } : x)));
  }

  function nyYta() {
    const id = "abcdefghij".split("").map((b) => `yta-${b}`).find((i) => !ytor.some((x) => x.id === i));
    if (!id) return;
    const teknik = kat.tekniker[0];
    const r = regler[kat.id]?.[teknik];
    const mm = { breddMm: Math.min(80, r?.maxBreddMm ?? 80), hojdMm: Math.min(50, r?.maxHojdMm ?? 50) };
    const lika = ytor.filter((x) => x.namn.startsWith(YTNAMN[vy])).length;
    setYtor((ys) => [...ys, { id, namn: lika ? `${YTNAMN[vy]} ${lika + 1}` : YTNAMN[vy], vy, ...iForm({ x: 0.35, y: 0.4, w: 0.3, h: 0.2 }, mm, ruta), ...mm, teknik, motiv: "bada", form: formerFor(teknik)[0] }]);
    setVald(id);
  }

  // ── Dra i fotot ──
  const scen = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; lage: "flytta" | "storlek"; fran: [number, number]; start: Ruta } | null>(null);
  const punkt = (e: React.PointerEvent): [number, number] => {
    const b = scen.current!.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
  };
  function ner(e: React.PointerEvent, x: EgenYta, lage: "flytta" | "storlek") {
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    setVald(x.id);
    drag.current = { id: x.id, lage, fran: punkt(e), start: { x: x.x, y: x.y, w: x.w, h: x.h } };
  }
  function flytta(e: React.PointerEvent) {
    const g = drag.current;
    const mal = g && ytor.find((x) => x.id === g.id);
    if (!g || !mal) return;
    const [px, py] = punkt(e);
    const [dx, dy] = [(px - g.fran[0]) / ruta.w, (py - g.fran[1]) / ruta.h];
    const s = g.start;
    if (g.lage === "flytta") return andraYta(g.id, { x: r4(kl(s.x + dx, 0, 1 - s.w)), y: r4(kl(s.y + dy, 0, 1 - s.h)) });
    // Storleken följer måttets form; hörnet stannar vid produktens kant.
    const prop = s.h / s.w;
    const w = kl(Math.max(s.w + dx, (s.h + dy) / prop), 0.03, Math.min(1 - s.x, (1 - s.y) / prop));
    andraYta(g.id, { w: r4(w), h: r4(w * prop) });
  }
  const slapp = () => (drag.current = null);

  const matt = (x: EgenYta, n: Partial<Pick<EgenYta, "breddMm" | "hojdMm">>) => {
    const mm = { breddMm: n.breddMm ?? x.breddMm, hojdMm: n.hojdMm ?? x.hojdMm };
    andraYta(x.id, mm.breddMm > 0 && mm.hojdMm > 0 ? { ...mm, ...iForm(x, mm, ruta) } : mm);
  };

  async function spara() {
    setVantar("sparar");
    const data: EgenProduktData = {
      namn,
      kategori: kat.id,
      ...(pris.trim() ? { prisKr: tal(pris) } : {}),
      storlekar: storlekar.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean),
      farger: stickad ? [] : farger,
      ytor: stickad ? [] : ytor,
    };
    const svar = await sparaProdukt(produkt?.id ?? null, sku, data).catch(() => ({ fel: "Kunde inte spara." }) as Svar);
    setVantar("");
    setBesked(svar);
    if (svar && "ok" in svar && !produkt) router.push("/newwave/craft/produkter");
  }

  const filval = (
    <input
      type="file"
      accept="image/png,image/jpeg,image/webp"
      className="sr-only"
      data-foto
      disabled={Boolean(vantar)}
      onChange={(e) => {
        void laddaUpp(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );

  return (
    <div className="m-sida">
      <Sidhuvud oga={oga} titel={produkt ? namn || produkt.data.namn : "Ny produkt"}>
        {produkt ? (
          <>
            <button
              type="button"
              className="m-knapp-tyst m-fara"
              onClick={async () => {
                if (!confirm(hos && (hos.klubbprodukter || hos.ordrar) ? "Produkten används. Den döljs i stället för att tas bort och säljs inte längre. Fortsätta?" : `Ta bort ${produkt.data.namn}?`)) return;
                const svar = await taBortProdukt(produkt.id);
                if (svar && "ok" in svar && svar.borta) return router.push("/newwave/craft/produkter");
                if (svar && "ok" in svar) setDold(true);
                setBesked(svar);
              }}
            >
              Ta bort
            </button>
            <button
              type="button"
              className="m-knapp-tyst"
              onClick={async () => {
                if (!dold && hos?.klubbprodukter && !confirm(`${produkt.data.namn} ligger i ${hos.klubbprodukter === 1 ? "en klubbs shop" : `${hos.klubbprodukter} klubbprodukter`} och slutar säljas där. Dölja?`)) return;
                const svar = await doljProdukt(produkt.id, !dold);
                if (svar && "ok" in svar) setDold(!dold);
                setBesked(svar);
              }}
            >
              {dold ? "Visa" : "Dölj"}
            </button>
          </>
        ) : null}
        <button type="button" className="m-knapp" disabled={Boolean(vantar)} onClick={spara} data-spara-egen>
          {vantar === "sparar" ? "Sparar…" : "Spara"}
        </button>
      </Sidhuvud>

      <div className={stickad ? "grid max-w-[560px] gap-[14px]" : "grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_360px]"}>
        {stickad ? null : (
          <section className="m-kort grid gap-3 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <nav className="m-filter" aria-label="Vy">
                {VYER.map((v) => (
                  <button key={v} type="button" aria-pressed={vy === v} onClick={() => setVy(v)}>
                    {VY_NAMN[v]}
                  </button>
                ))}
              </nav>
              {foto ? (
                <div className="flex gap-2">
                  <label className="m-knapp-tyst m-liten cursor-pointer">
                    Byt foto
                    {filval}
                  </label>
                  <button type="button" className="m-knapp m-liten" onClick={nyYta} disabled={ytor.length >= 6} data-ny-yta>
                    + Yta
                  </button>
                </div>
              ) : null}
            </div>
            <div className="m-bild">
              {foto ? (
                <div ref={scen} className="relative w-full select-none" style={{ aspectRatio: "1 / 1", maxHeight: "58vh", maxWidth: "58vh", touchAction: "none" }} onPointerMove={flytta} onPointerUp={slapp} onPointerCancel={slapp}>
                  <img src={fotoUrl(foto.id, 1200)} alt={`${namn} ${farg.namn}`} draggable={false} className="absolute inset-0 h-full w-full object-contain" />
                  {iVyn.map((x) => {
                    const ar = x.id === vald;
                    return (
                      <div
                        key={x.id}
                        className={`group absolute cursor-move border-2 border-[var(--m-ink)] bg-white/25 ${ar ? "z-10" : "hover:z-20"}`}
                        title={x.namn}
                        style={{ left: `${(ruta.x + x.x * ruta.w) * 100}%`, top: `${(ruta.y + x.y * ruta.h) * 100}%`, width: `${x.w * ruta.w * 100}%`, height: `${x.h * ruta.h * 100}%`, touchAction: "none", boxShadow: "0 0 0 1.5px rgba(255,255,255,0.85)" }}
                        onPointerDown={(e) => ner(e, x, "flytta")}
                        data-ruta={x.id}
                      >
                        <span className={`pointer-events-none absolute -top-6 left-0 whitespace-nowrap rounded-full bg-[var(--m-ink)] px-2 py-0.5 text-[11px] font-bold text-[var(--m-on-ink)] ${ar ? "" : "hidden group-hover:block"}`}>{x.namn}</span>
                        <span className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-[var(--m-ink)] bg-[var(--m-surface)]" onPointerDown={(e) => ner(e, x, "storlek")} data-horn={x.id} />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <label className="grid aspect-square max-h-[58vh] w-full cursor-pointer place-items-center" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), void laddaUpp(e.dataTransfer.files[0]))}>
                  <span className="m-knapp">{vantar === "foto" ? "Laddar upp…" : `Lägg till foto ${VY_NAMN[vy].toLocaleLowerCase("sv")}`}</span>
                  {filval}
                </label>
              )}
            </div>
            <ul className="grid gap-2">
              {farger.map((f, i) => (
                <li key={i} className={`flex items-center gap-2 rounded-[var(--m-r-sm)] p-2 ${i === fi && farger.length > 1 ? "bg-[var(--m-falt)]" : ""}`} onClick={() => setFi(i)} onFocus={() => setFi(i)}>
                  <input type="color" value={f.hex} aria-label={`Färgkod ${f.namn || i + 1}`} className="h-9 w-9 flex-none cursor-pointer rounded-full border-0 bg-transparent p-0" onChange={(e) => andraFarg(i, { hex: e.target.value.toUpperCase() })} />
                  <input className="m-in min-w-0 flex-1" value={f.namn} maxLength={40} placeholder="Färgens namn" aria-label="Färgens namn" onChange={(e) => andraFarg(i, { namn: e.target.value })} />
                  <input className="m-in !w-[112px] flex-none uppercase tabular-nums" key={`${i}-${f.hex}`} defaultValue={f.hex} maxLength={7} aria-label="Färgkod" onBlur={(e) => (/^#?[0-9a-f]{6}$/i.test(e.target.value.trim()) ? andraFarg(i, { hex: `#${e.target.value.trim().replace("#", "")}`.toUpperCase() }) : (e.target.value = f.hex))} />
                  <span className="m-dam hidden whitespace-nowrap sm:block">{Object.keys(f.foton).length} {Object.keys(f.foton).length === 1 ? "foto" : "foton"}</span>
                  {farger.length > 1 ? (
                    <button
                      type="button"
                      className="m-rund m-kryss"
                      aria-label={`Ta bort färgen ${f.namn}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFarger((fs) => fs.filter((_, k) => k !== i));
                        setFi(0);
                      }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                        <path d="M6 6l12 12M18 6 6 18" />
                      </svg>
                    </button>
                  ) : null}
                </li>
              ))}
              {farger.length < 20 ? (
                <li>
                  <button
                    type="button"
                    className="m-knapp-tyst m-liten"
                    onClick={() => {
                      setFarger((fs) => [...fs, { namn: "", hex: ["#111111", "#FFFFFF", "#1D2A4D", "#B3202C", "#C9CCD1"].find((h) => !fs.some((f) => f.hex === h)) ?? "#808080", foton: {} }]);
                      setFi(farger.length);
                    }}
                    data-ny-farg
                  >
                    + Färg
                  </button>
                </li>
              ) : null}
            </ul>
          </section>
        )}

        <aside className="grid gap-[14px]">
          <section className="m-kort grid gap-4 p-5">
            <div className="m-falt">
              <label htmlFor="eg-namn">Namn</label>
              <input id="eg-namn" value={namn} maxLength={80} onChange={(e) => setNamn(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="m-falt">
                <label htmlFor="eg-sku">Artikelnummer</label>
                <input id="eg-sku" value={sku} maxLength={40} disabled={Boolean(produkt)} onChange={(e) => setSku(e.target.value)} />
              </div>
              <div className="m-falt">
                <label htmlFor="eg-pris">Pris, kr</label>
                <input id="eg-pris" inputMode="numeric" value={pris} onChange={(e) => setPris(e.target.value)} />
              </div>
            </div>
            <div className="m-falt">
              <label htmlFor="eg-kat">Kategori</label>
              <select id="eg-kat" value={kat.id} onChange={(e) => bytKategori(e.target.value)}>
                {kategorier.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.namn}
                  </option>
                ))}
              </select>
            </div>
            <div className="m-falt">
              <label htmlFor="eg-storlekar">Storlekar</label>
              <input id="eg-storlekar" value={storlekar} placeholder="S, M, L" onChange={(e) => setStorlekar(e.target.value)} />
            </div>
          </section>

          {!stickad && ytor.length ? (
            <section className="m-kort grid gap-4 p-5">
              <div className="m-val">
                {ytor.map((x) => (
                  <button key={x.id} type="button" aria-pressed={x.id === vald} onClick={() => (setVald(x.id), setVy(x.vy))}>
                    {x.namn}
                  </button>
                ))}
              </div>
              {y ? (
                <>
                  <div className="m-falt">
                    <label htmlFor="eg-yta">Ytans namn</label>
                    <input id="eg-yta" value={y.namn} maxLength={30} onChange={(e) => andraYta(y.id, { namn: e.target.value })} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="m-falt">
                      <label htmlFor="eg-b">Bredd, mm</label>
                      <input id="eg-b" type="number" min={5} max={2000} step={1} value={y.breddMm || ""} onChange={(e) => matt(y, { breddMm: Number(e.target.value) })} />
                    </div>
                    <div className="m-falt">
                      <label htmlFor="eg-h">Höjd, mm</label>
                      <input id="eg-h" type="number" min={5} max={2000} step={1} value={y.hojdMm || ""} onChange={(e) => matt(y, { hojdMm: Number(e.target.value) })} />
                    </div>
                  </div>
                  <div className="m-falt">
                    <label htmlFor="eg-teknik">Teknik</label>
                    <select id="eg-teknik" value={y.teknik} onChange={(e) => {
                        const t = e.target.value as Teknik;
                        andraYta(y.id, { teknik: t, form: formerFor(t).includes(y.form) ? y.form : formerFor(t)[0] });
                      }}>
                      {kat.tekniker.map((t) => (
                        <option key={t} value={t}>
                          {TEKNIK_NAMN[t]}
                        </option>
                      ))}
                    </select>
                    {regel ? <p className="m-dam">{regelText(regel)}</p> : null}
                  </div>
                  {formerFor(y.teknik).length > 1 ? (
                    <div className="m-falt">
                      <label htmlFor="eg-form">Emblemets form</label>
                      <select id="eg-form" value={y.form} onChange={(e) => andraYta(y.id, { form: e.target.value as EgenYta["form"] })}>
                        {formerFor(y.teknik).map((f) => (
                          <option key={f} value={f}>
                            {FORM_NAMN[f]}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  <div className="m-falt">
                    <label htmlFor="eg-motiv">Motiv</label>
                    <select id="eg-motiv" value={y.motiv} onChange={(e) => andraYta(y.id, { motiv: e.target.value as EgenYta["motiv"] })}>
                      {MOTIV.map((m) => (
                        <option key={m} value={m}>
                          {MOTIV_NAMN[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center justify-between gap-3 text-[14px]">
                    Rundad yta
                    <button type="button" role="switch" aria-checked={Boolean(y.rundad)} aria-label="Rundad yta" className="m-brytare" onClick={() => andraYta(y.id, { rundad: !y.rundad })} />
                  </label>
                  <button
                    type="button"
                    className="m-knapp-tyst m-liten m-fara justify-self-start"
                    onClick={() => {
                      setYtor((ys) => ys.filter((x) => x.id !== y.id));
                      setVald(ytor.find((x) => x.id !== y.id)?.id ?? null);
                    }}
                  >
                    Ta bort ytan
                  </button>
                </>
              ) : null}
            </section>
          ) : null}
        </aside>
      </div>
      {besked ? (
        <div role={"fel" in besked ? "alert" : "status"} className="m-besked">
          {"fel" in besked ? besked.fel : besked.ok}
          <button type="button" onClick={() => setBesked(null)}>
            OK
          </button>
        </div>
      ) : null}
    </div>
  );
}
