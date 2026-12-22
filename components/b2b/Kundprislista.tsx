"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { KlubbValjare } from "@/components/konto/KlubbValjare";
import { Ruta } from "@/components/newwave/mall/Ruta";
import type { Kundprislista as Lista } from "@/lib/b2b/kundpris";
import type { KlubbTraff } from "@/lib/konto/klubbsok";
import { raderaKundpriser, sparaKundpriser } from "./actions";
import { minOk, type PrisFalt, prisOk, type PrisRad, PrisRader, tal } from "./PrisRader";

type Rad = PrisRad & { /** Bolagets pris och minsta antal, som gäller när listan inte har något eget. */ bas: number | null; basMin: number; /** Bolagets egen produkt eller stickeriets halsduk: New Wave sätter inget pris på den. */ egen?: boolean };

const text = (n: number) => String(n).replace(".", ",");

/** En kundprislista: namnet, rabatten, mottagarna och de egna priserna. Ett tomt pris betyder bolagets pris med rabatten. */
export function Kundprislista({ lista, kunder, klubbar, rader }: { lista: Lista | null; kunder: { id: string; namn: string; typ: string; annan?: string }[]; klubbar: KlubbTraff[]; rader: Rad[] }) {
  const router = useRouter();
  const [namn, setNamn] = useState(lista?.namn ?? "");
  const [rabatt, setRabatt] = useState(lista?.rabatt ? text(Math.round(lista.rabatt * 10_000) / 100) : "");
  const [valda, setValda] = useState(() => new Set((lista?.mottagare ?? []).filter((m) => m.typ === "kund").map((m) => m.id)));
  const [valdaKlubbar, setValdaKlubbar] = useState(klubbar);
  const [falt, setFalt] = useState<Record<string, PrisFalt>>(() => Object.fromEntries(Object.entries(lista?.priser ?? {}).map(([sku, p]) => [sku, { pris: text(p.pris), min: text(p.minQty) }])));
  const [besked, setBesked] = useState<{ ok?: boolean; fel?: string } | null>(null);
  const [vantar, start] = useTransition();
  const andrat = () => setBesked(null);

  const procent = rabatt.trim() ? tal(rabatt) : 0;
  const rabattOk = procent >= 0 && procent < 100;
  const perSku = new Map(rader.map((r) => [r.sku, r]));
  const nu = (sku: string): PrisFalt => falt[sku] ?? { pris: "", min: "" };
  const med = Object.entries(falt).filter(([, f]) => f.pris.trim());
  const min = (sku: string, f: PrisFalt) => (f.min.trim() ? tal(f.min) : (perSku.get(sku)?.basMin ?? 1));
  // Ett minsta antal utan eget pris sparas inte: då är priset det som saknas.
  const ogiltiga = new Set([...med.filter(([sku, f]) => !prisOk(tal(f.pris)) || !minOk(min(sku, f))), ...Object.entries(falt).filter(([, f]) => !f.pris.trim() && f.min.trim())].map(([sku]) => sku));
  const basen = (sku: string) => {
    const r = perSku.get(sku);
    return r?.bas == null ? (r?.egen ? "Saknas" : "New Wave") : text(Math.round(r.bas * (1 - (rabattOk ? procent : 0) / 100) * 100) / 100);
  };

  const spara = () =>
    start(async () => {
      const r = await sparaKundpriser({
        id: lista?.id,
        namn,
        rabatt: procent,
        priser: med.map(([sku, f]) => ({ sku, pris: tal(f.pris), minQty: min(sku, f) })),
        mottagare: [...[...valda].map((id) => ({ typ: "kund" as const, id })), ...valdaKlubbar.map((k) => ({ typ: "klubb" as const, id: k.id }))],
      });
      if ("fel" in r) return setBesked({ fel: r.fel });
      setBesked({ ok: true });
      if (!lista) router.replace(`/newwave/craft/bestallningar/priser/kunder/${r.id}`);
      router.refresh();
    });

  return (
    <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="m-kort m-lista min-w-0 lg:order-1 order-2">
        <PrisRader rader={rader} falt={nu} tomt={(sku) => ({ pris: basen(sku), min: String(perSku.get(sku)?.basMin ?? 1) })} ogiltiga={ogiltiga} onAndra={(sku, f) => { andrat(); setFalt((v) => ({ ...v, [sku]: { ...nu(sku), ...f } })); }} />
      </section>
      <aside className="order-1 grid gap-[14px] lg:sticky lg:top-6 lg:order-2">
        <section className="m-kort grid gap-4 p-5">
          <div className="m-falt">
            <label htmlFor="kp-namn">Namn</label>
            <input id="kp-namn" value={namn} maxLength={120} onChange={(e) => { andrat(); setNamn(e.target.value); }} />
          </div>
          <div className="m-falt">
            <label htmlFor="kp-rabatt">Rabatt på bolagets pris, %</label>
            <input id="kp-rabatt" inputMode="decimal" value={rabatt} placeholder="0" aria-invalid={!rabattOk} onChange={(e) => { andrat(); setRabatt(e.target.value); }} />
          </div>
          <div className="grid gap-2">
            <span className="m-oga-utan">Gäller för</span>
            {kunder.map((k) => (
              <label key={k.id} className="flex min-h-[32px] items-center gap-2 text-[14px]">
                <input
                  type="checkbox"
                  checked={valda.has(k.id)}
                  onChange={(e) => {
                    andrat();
                    setValda((v) => (e.target.checked ? new Set([...v, k.id]) : new Set([...v].filter((x) => x !== k.id))));
                  }}
                />
                <span className="min-w-0 flex-1 truncate">{k.namn}</span>
                <span className="m-dam shrink-0">{k.annan && !valda.has(k.id) ? `Har ${k.annan}` : k.typ}</span>
              </label>
            ))}
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-[14px]">{valdaKlubbar.length ? valdaKlubbar.map((k) => k.namn).join(", ") : kunder.length ? "" : "Inga klubbar valda"}</span>
              <Ruta knapp={{ label: "Välj klubbar", className: "m-knapp-tyst m-liten shrink-0" }} titel="Klubbar" bred>
                {/* Fältet i KlubbValjare skickas inte: valet hålls här och sparas med resten av listan. */}
                <KlubbValjare valda={valdaKlubbar} onAndra={(_n, v) => { andrat(); setValdaKlubbar(v); }} />
              </Ruta>
            </div>
          </div>
          <button type="button" className="m-knapp m-bred" disabled={vantar || !namn.trim() || !rabattOk || ogiltiga.size > 0} onClick={spara}>
            {vantar ? "Sparar…" : "Spara"}
          </button>
          {besked?.fel ? (
            <p role="alert" className="m-fel">
              {besked.fel}
            </p>
          ) : besked?.ok ? (
            <p role="status" className="m-dam">
              Sparat.
            </p>
          ) : null}
        </section>
        {lista ? (
          <button
            type="button"
            className="m-knapp-tyst m-liten justify-self-start"
            disabled={vantar}
            onClick={() => {
              if (!window.confirm(`Ta bort ${lista.namn}? Kunderna får bolagets priser.`)) return;
              start(async () => {
                const r = await raderaKundpriser(lista.id);
                if ("fel" in r) setBesked({ fel: r.fel });
                else router.push("/newwave/craft/bestallningar/priser/kunder");
              });
            }}
          >
            Ta bort prislistan
          </button>
        ) : null}
      </aside>
    </div>
  );
}
