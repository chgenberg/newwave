"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import type { Ratt } from "@/lib/bildmallar/mallar";
import { importera, type Svar } from "./actions";
import { MallSok, type Mallval } from "./MallSok";

const MAX = 9_500_000;

export function Besked({ s }: { s: Svar }) {
  if (!s) return null;
  return "fel" in s ? (
    <p role="alert" className="m-fel">
      {s.fel}
    </p>
  ) : (
    <p role="status" className="m-dam">
      {s.ok}
    </p>
  );
}

/** Fotografen, källan och sista dagen ett eget foto får användas (krav 16.3). */
export function RattFalt({ ratt, onVal, id = "ratt" }: { ratt: Ratt; onVal: (r: Ratt) => void; id?: string }) {
  const falt = (nyckel: keyof Ratt, etikett: string, typ = "text") => (
    <div className="m-falt">
      <label htmlFor={`${id}-${nyckel}`}>{etikett}</label>
      <input id={`${id}-${nyckel}`} type={typ} value={ratt[nyckel] ?? ""} maxLength={200} onChange={(e) => onVal({ ...ratt, [nyckel]: e.target.value || undefined })} />
    </div>
  );
  return (
    <>
      {falt("fotograf", "Fotograf")}
      {falt("kalla", "Källa")}
      {falt("till", "Får användas till och med", "date")}
    </>
  );
}

const avFilen = (namn: string) => namn.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 80) || "Foto";

/**
 * Nya mallar ur egna foton. Ett foto öppnas i verktyget med en yta mitt på; flera foton på en gång får filernas namn och
 * samma typ, rätt och ytor.
 */
export function NyMall({ typer, mallar }: { typer: { id: string; namn: string }[]; mallar: Mallval[] }) {
  const router = useRouter();
  const [s, setS] = useState<Svar>(null);
  const [filer, setFiler] = useState<File[]>([]);
  const [klara, setKlara] = useState<number | null>(null);
  const [oppen, setOppen] = useState(false);
  const [mer, setMer] = useState(false);
  const [ratt, setRatt] = useState<Ratt>({});
  const [ytor, setYtor] = useState<Mallval | null>(null);
  const pending = klara !== null;
  const flera = filer.length > 1;

  async function skicka(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const stora = filer.filter((f) => f.size > MAX).map((f) => f.name);
    if (stora.length) return setS({ fel: `${stora.slice(0, 3).join(", ")} är för stort (högst 9 MB).` });
    setS(null);
    setKlara(0);
    const fel: string[] = [];
    let id: string | undefined;
    for (const [i, f] of filer.entries()) {
      setKlara(i);
      const en = new FormData();
      en.set("foto", f);
      en.set("namn", flera ? avFilen(f.name) : String(form.get("namn") ?? ""));
      en.set("typ", String(form.get("typ") ?? "studio"));
      en.set("ratt", String(form.get("ratt") ?? ""));
      for (const k of ["fotograf", "kalla", "till"] as const) if (ratt[k]) en.set(k, ratt[k]);
      if (ytor) en.set("ytor", ytor.id);
      const r = await fetch("/api/v1/bildmallar", { method: "POST", body: en }).catch(() => null);
      const j = (await r?.json().catch(() => null)) as { id?: string; fel?: string } | null;
      if (j?.id) id = j.id;
      else fel.push(flera ? `${f.name}: ${j?.fel ?? "gick inte att spara."}` : (j?.fel ?? "Mallen gick inte att spara."));
    }
    if (!flera && id) return router.push(`/newwave/craft/bildmallar/${id}`);
    setKlara(null);
    router.refresh();
    if (fel.length) return setS({ fel: fel.slice(0, 4).join(" ") });
    setFiler([]);
    setOppen(false);
  }
  return (
    <>
      <button type="button" className="m-knapp" onClick={() => setOppen(true)} aria-haspopup="dialog">
        Ny mall
      </button>
      <Ruta titel="Ny mall" oppen={oppen} onStang={() => setOppen(false)} last={pending}>
        <form onSubmit={skicka} className="grid gap-4">
          <div className="m-falt">
            <label htmlFor="nm-foto">Foton</label>
            <input id="nm-foto" name="foto" type="file" multiple accept="image/jpeg,image/png,image/webp" required className="text-[13.5px]" onChange={(e) => setFiler([...(e.target.files ?? [])])} />
          </div>
          {flera ? null : (
            <div className="m-falt">
              <label htmlFor="nm-namn">Namn</label>
              <input id="nm-namn" name="namn" required maxLength={80} placeholder="Hoodie fram, svart" />
            </div>
          )}
          <div className="m-falt">
            <label htmlFor="nm-typ">Typ</label>
            <select id="nm-typ" name="typ" defaultValue="studio">
              {typer.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.namn}
                </option>
              ))}
            </select>
          </div>
          {mer ? (
            <>
              <RattFalt ratt={ratt} onVal={setRatt} id="nm" />
              {mallar.length ? <MallSok id="nm-ytor" etikett="Samma ytor som" mallar={mallar} vald={ytor} onVal={setYtor} /> : null}
            </>
          ) : (
            <button type="button" className="m-lank justify-self-start text-[13.5px]" onClick={() => setMer(true)} data-mer>
              Fotograf, giltighetstid och ytor
            </button>
          )}
          <label className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-snug">
            <input type="checkbox" name="ratt" value="1" required className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--m-ink)]" />
            <span>{flera ? "Vi har rätt att använda fotona." : "Vi har rätt att använda fotot."}</span>
          </label>
          <button type="submit" disabled={pending} className="m-knapp m-bred">
            {pending ? (flera ? `Sparar ${klara! + 1} av ${filer.length}…` : "Sparar…") : flera ? `Skapa ${filer.length} mallar` : "Skapa"}
          </button>
          <Besked s={s} />
        </form>
      </Ruta>
    </>
  );
}

/** Mallar ur New Waves egna produktfoton, med deras inritade ytor. `egna`: bolaget har egna produkter, vars foton också blir mallar. */
export function ImporteraNwg({ egna = false }: { egna?: boolean }) {
  const [s, action, pending] = useActionState<Svar>(importera, null);
  const [stangd, setStangd] = useState<Svar>(null);
  return (
    <form action={action} className="contents">
      <button type="submit" disabled={pending} className="m-knapp-tyst">
        {pending ? "Importerar…" : egna ? "Importera produktfoton" : "Importera New Waves foton"}
      </button>
      {s && s !== stangd && !pending ? (
        <div role={"fel" in s ? "alert" : "status"} className="m-besked">
          {"fel" in s ? s.fel : s.ok}
          <button type="button" onClick={() => setStangd(s)}>
            OK
          </button>
        </div>
      ) : null}
    </form>
  );
}
