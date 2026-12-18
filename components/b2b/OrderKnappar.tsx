"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { avbrytBestallning, godkannBestallning, skickaBestallning } from "./actions";

/** Orderns knappar: godkänn och skicka (personalen), ändra och avbryt. Vilka som visas avgör sidan. */
export function OrderKnappar({ id, sida, godkann, skicka, avbryt, andra }: { id: string; sida: string; godkann?: boolean; skicka?: boolean; avbryt?: boolean; andra?: string }) {
  const router = useRouter();
  const [vantar, start] = useTransition();
  const [besked, setBesked] = useState<{ fel?: string; ok?: string } | null>(null);
  const [skal, setSkal] = useState("");
  const kor = (f: () => Promise<{ fel: string } | { ok: true } | { vantar: string } | object>) =>
    start(async () => {
      const r = (await f()) as { fel?: string; vantar?: string };
      setBesked(r.fel ? { fel: r.fel } : r.vantar ? { ok: r.vantar } : null);
      router.refresh();
    });
  return (
    <div className="grid gap-2">
      {godkann ? (
        <button type="button" className="m-knapp m-bred" disabled={vantar} onClick={() => kor(() => godkannBestallning(id, sida))}>
          Godkänn ordern
        </button>
      ) : null}
      {skicka ? (
        <button type="button" className={godkann ? "m-knapp-tyst" : "m-knapp m-bred"} disabled={vantar} onClick={() => kor(() => skickaBestallning(id, sida))}>
          Skicka till New Wave nu
        </button>
      ) : null}
      {andra ? (
        <a href={andra} className="m-knapp-tyst">
          Ändra
        </a>
      ) : null}
      {avbryt ? (
        <Ruta knapp={{ label: "Avbryt ordern", className: "m-knapp-tyst m-fara" }} titel="Avbryt ordern" last={vantar}>
          <div className="grid gap-4">
            <div className="m-falt">
              <label htmlFor="avbryt-skal">Varför?</label>
              <input id="avbryt-skal" value={skal} onChange={(e) => setSkal(e.target.value)} autoComplete="off" />
            </div>
            <p className="m-dam">Det går inte att ångra.</p>
            <button type="button" className="m-knapp m-bred" disabled={vantar} onClick={() => kor(() => avbrytBestallning(id, skal, sida))}>
              Avbryt ordern
            </button>
          </div>
        </Ruta>
      ) : null}
      {besked?.fel ? (
        <p role="alert" className="m-fel">
          {besked.fel}
        </p>
      ) : besked?.ok ? (
        <p role="status" className="m-dam">
          {besked.ok}
        </p>
      ) : null}
    </div>
  );
}
