"use client";

/* eslint-disable @next/next/no-img-element -- plaggets eget foto */
import { useRef, useState } from "react";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { aterstall, spara, type Svar } from "../actions";

type Vy = "fram" | "bak" | "vanster" | "hoger";
type R = { x: number; y: number; w: number; h: number };
type Zon = R & { id: string; breddCm: number; hojdCm: number; snorenOvanpa?: boolean };
type Hinder = R & { vad: string };
type VyBild = { vy: Vy; url: string; ruta: R; bredd: number; hojd: number; rek: R | null };

const VY_NAMN: Record<Vy, string> = { fram: "Framifrån", bak: "Bakifrån", vanster: "Vänster sida", hoger: "Höger sida" };
const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
const r1 = (v: number) => Math.round(v * 10) / 10;
const kl = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/**
 * Ytorna och hindren på plaggets eget foto (krav 5.3). Rutorna sparas i andelar av plaggets ruta i fotot, som i
 * lib/nwg/plagg.json; ytans mått i cm räknas ur plaggets mått.
 */
export function PlaggVerktyg({
  nr,
  namn: startNamn,
  oga,
  vyer,
  start,
  egna,
  zonId,
}: {
  nr: string;
  namn: string;
  oga: React.ReactNode;
  vyer: VyBild[];
  start: { breddCm: number; hojdCm: number; zoner: Zon[]; hinder: Hinder[] } | null;
  egna: boolean;
  zonId: { id: string; namn: string; vy: Vy }[];
}) {
  const [namn, setNamn] = useState(startNamn);
  const [breddCm, setBreddCm] = useState(start?.breddCm || 0);
  const [hojdCm, setHojdCm] = useState(start?.hojdCm || 0);
  const [zoner, setZoner] = useState<Zon[]>(start?.zoner ?? []);
  const [hinder, setHinder] = useState<Hinder[]>(start?.hinder ?? []);
  const [vy, setVy] = useState<Vy>(vyer[0]?.vy ?? "fram");
  const [vald, setVald] = useState<{ typ: "zon" | "hinder"; i: number } | null>(null);
  const [besked, setBesked] = useState<Svar>(null);
  const [sparar, setSparar] = useState(false);
  const bild = vyer.find((v) => v.vy === vy) ?? vyer[0];
  const ruta = bild?.ruta ?? { x: 0, y: 0, w: 1, h: 1 };
  // Plaggets ruta → bilden och tillbaka (rutorna sparas i andelar av plaggets ruta).
  const iBild = (r: R): R => ({ x: ruta.x + r.x * ruta.w, y: ruta.y + r.y * ruta.h, w: r.w * ruta.w, h: r.h * ruta.h });
  const cm = (r: R) => ({ breddCm: r1(r.w * breddCm), hojdCm: r1(r.h * hojdCm) });
  const scen = useRef<HTMLDivElement>(null);
  const drag = useRef<{ typ: "zon" | "hinder"; i: number; lage: "flytta" | "storlek"; fran: [number, number]; start: R } | null>(null);
  const punkt = (e: React.PointerEvent): [number, number] => {
    const b = scen.current!.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
  };
  const andraRuta = (typ: "zon" | "hinder", i: number, r: R) => {
    if (typ === "zon") setZoner((zs) => zs.map((z, k) => (k === i ? { ...z, ...r, ...cm(r) } : z)));
    else setHinder((hs) => hs.map((h, k) => (k === i ? { ...h, ...r } : h)));
  };
  function ner(e: React.PointerEvent, typ: "zon" | "hinder", i: number, lage: "flytta" | "storlek") {
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    setVald({ typ, i });
    const r = typ === "zon" ? zoner[i] : hinder[i];
    drag.current = { typ, i, lage, fran: punkt(e), start: { x: r.x, y: r.y, w: r.w, h: r.h } };
  }
  function flytta(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const [px, py] = punkt(e);
    const [dx, dy] = [(px - d.fran[0]) / ruta.w, (py - d.fran[1]) / ruta.h];
    const s = d.start;
    const r = d.lage === "flytta" ? { x: r4(kl(s.x + dx, 0, 1 - s.w)), y: r4(kl(s.y + dy, 0, 1 - s.h)), w: s.w, h: s.h } : { x: s.x, y: s.y, w: r4(kl(s.w + dx, 0.01, 1 - s.x)), h: r4(kl(s.h + dy, 0.01, 1 - s.y)) };
    andraRuta(d.typ, d.i, r);
  }
  const upp = () => (drag.current = null);

  const ledigaYtor = zonId.filter((z) => z.vy === vy && !zoner.some((x) => x.id === z.id));
  const lagTillYta = (id: string) => {
    // En ny yta börjar i New Waves rekommenderade yta om fotot har en, annars mitt på plagget.
    const rek = bild?.rek ? { x: (bild.rek.x - ruta.x) / ruta.w, y: (bild.rek.y - ruta.y) / ruta.h, w: bild.rek.w / ruta.w, h: bild.rek.h / ruta.h } : { x: 0.35, y: 0.25, w: 0.3, h: 0.15 };
    const r = { x: r4(kl(rek.x)), y: r4(kl(rek.y)), w: r4(kl(rek.w, 0.02)), h: r4(kl(rek.h, 0.02)) };
    setZoner((zs) => [...zs, { id, ...r, ...cm(r) }]);
    setVald({ typ: "zon", i: zoner.length });
  };
  const lagTillHinder = () => {
    setHinder((hs) => [...hs, { vad: "Hinder", x: 0.45, y: 0.3, w: 0.1, h: 0.2 }]);
    setVald({ typ: "hinder", i: hinder.length });
  };

  async function sparaNu() {
    setSparar(true);
    const r = await spara(nr, { namn, breddCm, hojdCm, zoner, hinder }).catch(() => ({ fel: "Kunde inte spara." }) as Svar);
    setSparar(false);
    setBesked(r);
  }

  const synligaZoner = zoner.map((z, i) => ({ z, i })).filter(({ z }) => zonId.find((x) => x.id === z.id)?.vy === vy);
  const valdZon = vald?.typ === "zon" ? zoner[vald.i] : null;
  const valtHinder = vald?.typ === "hinder" ? hinder[vald.i] : null;

  return (
    <div className="m-sida">
      <Sidhuvud oga={oga} titel={namn}>
        {egna ? (
          <button
            type="button"
            className="m-knapp-tyst"
            onClick={async () => {
              if (!confirm("Ta bort de egna ytorna och gå tillbaka till de inbyggda?")) return;
              setBesked(await aterstall(nr));
              location.reload();
            }}
          >
            Återställ
          </button>
        ) : null}
        <button type="button" className="m-knapp" disabled={sparar || !breddCm || !hojdCm || !zoner.length} onClick={sparaNu} data-spara-plagg>
          {sparar ? "Sparar…" : "Spara"}
        </button>
      </Sidhuvud>

      <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="m-kort grid gap-3 p-3">
          <nav className="m-filter justify-self-start" aria-label="Vy">
            {vyer.map((v) => (
              <button key={v.vy} type="button" aria-pressed={vy === v.vy} onClick={() => setVy(v.vy)}>
                {VY_NAMN[v.vy]}
              </button>
            ))}
          </nav>
          {bild ? (
            <div className="m-bild" style={{ background: "var(--m-tint)" }}>
              <div ref={scen} className="relative w-full select-none" style={{ aspectRatio: `${bild.bredd} / ${bild.hojd}`, maxHeight: "72vh", maxWidth: `calc(72vh * ${bild.bredd / bild.hojd})`, touchAction: "none" }} onPointerMove={flytta} onPointerUp={upp} onPointerCancel={upp}>
                <img src={bild.url} alt={namn} draggable={false} className="absolute inset-0 h-full w-full object-contain" />
                {[...synligaZoner.map(({ z, i }) => ({ typ: "zon" as const, i, r: z, etikett: zonId.find((x) => x.id === z.id)?.namn ?? z.id })), ...(vy === "fram" ? hinder.map((h, i) => ({ typ: "hinder" as const, i, r: h, etikett: h.vad })) : [])].map(({ typ, i, r, etikett }) => {
                  const b = iBild(r);
                  const ar = vald?.typ === typ && vald.i === i;
                  return (
                    <div
                      key={`${typ}-${i}`}
                      className={`group absolute cursor-move ${typ === "zon" ? "border-2 border-[var(--m-ink)] bg-white/25" : "border-2 border-dashed border-[var(--m-rosa)] bg-[var(--m-rosa)]/15"} ${ar ? "z-10" : "hover:z-20"}`}
                      title={etikett}
                      style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, touchAction: "none" }}
                      onPointerDown={(e) => ner(e, typ, i, "flytta")}
                      data-ruta={`${typ}-${i}`}
                    >
                      {/* Namnet på den valda ytan, och på den pekaren står över – ytor som ligger tätt skymmer annars varandras namn. */}
                      <span className={`pointer-events-none absolute -top-6 left-0 whitespace-nowrap rounded-full bg-[var(--m-ink)] px-2 py-0.5 text-[11px] font-bold text-[var(--m-on-ink)] ${ar ? "" : "hidden group-hover:block"}`}>{etikett}</span>
                      <span className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-[var(--m-ink)] bg-[var(--m-surface)]" onPointerDown={(e) => ner(e, typ, i, "storlek")} />
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="m-tomt">Plagget har inga foton i sortimentet.</p>
          )}
        </section>

        <aside className="grid gap-[14px]">
          <section className="m-kort grid gap-4 p-5">
            <div className="m-falt">
              <label htmlFor="pl-namn">Namn</label>
              <input id="pl-namn" value={namn} maxLength={120} onChange={(e) => setNamn(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="m-falt">
                <label htmlFor="pl-b">Plaggets bredd, cm</label>
                <input id="pl-b" type="number" min={10} max={200} step={0.1} value={breddCm || ""} onChange={(e) => {
                    const b = Number(e.target.value);
                    setBreddCm(b);
                    setZoner((zs) => zs.map((z) => ({ ...z, breddCm: r1(z.w * b) })));
                  }} />
              </div>
              <div className="m-falt">
                <label htmlFor="pl-h">Höjd, cm</label>
                <input id="pl-h" type="number" min={10} max={200} step={0.1} value={hojdCm || ""} onChange={(e) => {
                    const h = Number(e.target.value);
                    setHojdCm(h);
                    setZoner((zs) => zs.map((z) => ({ ...z, hojdCm: r1(z.h * h) })));
                  }} />
              </div>
            </div>
            {ledigaYtor.length ? (
              <div className="m-val">
                {ledigaYtor.map((z) => (
                  <button key={z.id} type="button" onClick={() => lagTillYta(z.id)} disabled={!breddCm || !hojdCm} title={!breddCm || !hojdCm ? "Ange plaggets mått först" : undefined}>
                    + {z.namn}
                  </button>
                ))}
                {vy === "fram" ? (
                  <button type="button" onClick={lagTillHinder}>
                    + Hinder
                  </button>
                ) : null}
              </div>
            ) : vy === "fram" ? (
              <div className="m-val">
                <button type="button" onClick={lagTillHinder}>
                  + Hinder
                </button>
              </div>
            ) : null}
            {valdZon ? (
              <div className="grid gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4">
                <p className="font-semibold">{zonId.find((x) => x.id === valdZon.id)?.namn}</p>
                <p className="m-dam">
                  {valdZon.breddCm.toLocaleString("sv-SE")} × {valdZon.hojdCm.toLocaleString("sv-SE")} cm
                </p>
                {valdZon.id === "mitt" ? (
                  <label className="flex items-center justify-between gap-3 text-[14px]">
                    Snören ovanpå
                    <button type="button" role="switch" aria-checked={Boolean(valdZon.snorenOvanpa)} aria-label="Snören ovanpå" className="m-brytare" onClick={() => setZoner((zs) => zs.map((z, k) => (k === vald!.i ? { ...z, snorenOvanpa: !z.snorenOvanpa } : z)))} />
                  </label>
                ) : null}
                <button
                  type="button"
                  className="m-knapp-tyst m-liten m-fara justify-self-start"
                  onClick={() => {
                    setZoner((zs) => zs.filter((_, k) => k !== vald!.i));
                    setVald(null);
                  }}
                >
                  Ta bort ytan
                </button>
              </div>
            ) : null}
            {valtHinder ? (
              <div className="grid gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4">
                <div className="m-falt">
                  <label htmlFor="pl-hinder">Hinder</label>
                  <input id="pl-hinder" value={valtHinder.vad} maxLength={40} placeholder="Knappslå, ficka, dragkedja" onChange={(e) => setHinder((hs) => hs.map((h, k) => (k === vald!.i ? { ...h, vad: e.target.value } : h)))} />
                </div>
                <button
                  type="button"
                  className="m-knapp-tyst m-liten m-fara justify-self-start"
                  onClick={() => {
                    setHinder((hs) => hs.filter((_, k) => k !== vald!.i));
                    setVald(null);
                  }}
                >
                  Ta bort hindret
                </button>
              </div>
            ) : null}
            <ul className="grid gap-1 text-[13.5px]">
              {zoner.map((z, i) => (
                <li key={z.id}>
                  <button type="button" className="m-lank" onClick={() => (setVy(zonId.find((x) => x.id === z.id)?.vy ?? "fram"), setVald({ typ: "zon", i }))}>
                    {zonId.find((x) => x.id === z.id)?.namn}
                  </button>{" "}
                  <span className="m-dam">
                    {z.breddCm.toLocaleString("sv-SE")} × {z.hojdCm.toLocaleString("sv-SE")} cm
                  </span>
                </li>
              ))}
            </ul>
          </section>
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
