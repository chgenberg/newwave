"use client";

import Link from "next/link";
import { useState } from "react";
import { useFar } from "@/components/newwave/Behorighet";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { SmeknamnFalt } from "./Atgard";

/**
 * Varningen i flödet för de valda klubbar som saknar det som designen ska hämta ur klubbregistret, med listan bakom ett
 * klick. De får wordmarkets egen text eller typsnitt tills det finns.
 */
export function Saknade({ vad, klubbar, onAndrad }: { vad: "smeknamn" | "typsnitt"; klubbar: { id: string; namn: string }[]; onAndrad: () => void }) {
  const far = useFar();
  const [oppen, setOppen] = useState(false);
  // Listan står still medan den fylls i, också när klubbarna får sitt smeknamn ett efter ett.
  const [lista, setLista] = useState(klubbar);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--m-r-sm)] bg-[var(--m-orange-bg)] px-4 py-3 text-[13.5px] text-[var(--m-orange)]" role="status" data-saknade={vad}>
      <p className="min-w-0 flex-1 font-semibold">
        {klubbar.length.toLocaleString("sv-SE")} {klubbar.length === 1 ? "klubb" : "klubbar"} saknar {vad} och får wordmarkets {vad === "smeknamn" ? "egen text" : "eget"}
      </p>
      <button type="button" aria-haspopup="dialog" className="font-bold underline underline-offset-4" onClick={() => (setLista(klubbar), setOppen(true))}>
        Visa
      </button>
      <Ruta titel={vad === "smeknamn" ? "Saknar smeknamn" : "Saknar typsnitt"} bred oppen={oppen} onStang={() => (setOppen(false), onAndrad())}>
        <ul className="-mx-7">
          {lista.slice(0, 200).map((k) => (
            <li key={k.id} className="m-rad min-h-[56px] grid-cols-[minmax(0,1fr)_auto] py-2 text-[var(--m-ink)]">
              <span className="truncate font-semibold">{k.namn}</span>
              {vad === "smeknamn" && far.register ? <SmeknamnFalt id={k.id} namn={k.namn} /> : null}
            </li>
          ))}
        </ul>
        {vad === "typsnitt" || lista.length > 200 ? (
          <Link href={`/newwave/craft/register/undantag?slag=${vad}`} className="m-knapp-tyst mt-5">
            Öppna listan i klubbregistret
          </Link>
        ) : null}
      </Ruta>
    </div>
  );
}
