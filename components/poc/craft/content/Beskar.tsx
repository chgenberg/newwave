"use client";

/* eslint-disable @next/next/no-img-element -- AI-bilderna är sparade filer */
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Ruta, useStangRuta } from "@/components/newwave/mall/Ruta";
import { MINSTA_DEL } from "@/lib/poc/materialFormat";

type Bild = { clubProductId: string; slag: "miljo" | "plagg"; url: string; alt: string; /** Beskuren för hand, och originalet finns kvar. */ beskuren?: boolean };
const inom = (v: number, max: number) => Math.min(max, Math.max(0, v));

/** Beskär en AI-bild för hand (lib/poc/beskar.ts): zooma, dra bilden på plats och spara, eller ta tillbaka hela bilden. */
export function Beskar({ bild, disabled }: { bild: Bild; disabled?: boolean }) {
  return (
    <Ruta knapp={{ label: "Beskär", className: "m-lank underline underline-offset-4", disabled, aria: `Beskär AI-bilden ${bild.slag === "miljo" ? "i miljö" : "av plagget"}` }} titel="Beskär">
      <Formular bild={bild} />
    </Ruta>
  );
}

function Formular({ bild }: { bild: Bild }) {
  const router = useRouter();
  const stang = useStangRuta();
  /** Delen som syns, i andelar av bilden: hörnet uppe till vänster och storleken. */
  const [u, setU] = useState({ x: 0, y: 0, del: 1 });
  const [vantar, setVantar] = useState(false);
  const [fel, setFel] = useState("");
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const flytta = (x: number, y: number) => setU((v) => ({ ...v, x: inom(x, 1 - v.del), y: inom(y, 1 - v.del) }));
  // Zoomen håller mitten kvar där den är.
  const zooma = (zoom: number) =>
    setU((v) => {
      const del = 1 / zoom;
      return { del, x: inom(v.x + (v.del - del) / 2, 1 - del), y: inom(v.y + (v.del - del) / 2, 1 - del) };
    });
  const spara = async (angra: boolean) => {
    setVantar(true);
    setFel("");
    try {
      const res = await fetch("/api/v1/craft/innehall/beskar", { method: angra ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clubProductId: bild.clubProductId, slag: bild.slag, bild: bild.url, ...(angra ? {} : { utsnitt: u }) }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Bilden gick inte att beskära.");
      router.refresh();
      stang();
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Bilden gick inte att beskära.");
      setVantar(false);
    }
  };
  return (
    <div className="grid gap-5">
      <div
        role="group"
        aria-label="Dra bilden på plats"
        tabIndex={0}
        className="relative mx-auto aspect-[2/3] w-full max-w-[360px] cursor-grab touch-none overflow-hidden rounded-[var(--m-r-sm)] bg-[var(--m-tint)] active:cursor-grabbing"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { px: e.clientX, py: e.clientY, x: u.x, y: u.y };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const r = e.currentTarget.getBoundingClientRect();
          flytta(d.x - ((e.clientX - d.px) / r.width) * u.del, d.y - ((e.clientY - d.py) / r.height) * u.del);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={(e) => {
          const steg = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
          if (!steg) return;
          e.preventDefault();
          flytta(u.x + steg[0] * 0.02, u.y + steg[1] * 0.02);
        }}
      >
        <img src={bild.url} alt={bild.alt} draggable={false} className="absolute max-w-none select-none" style={{ width: `${100 / u.del}%`, height: `${100 / u.del}%`, left: `${(-u.x / u.del) * 100}%`, top: `${(-u.y / u.del) * 100}%` }} />
      </div>
      <div className="m-falt">
        <label htmlFor="beskar-zoom">Zoom</label>
        <input id="beskar-zoom" type="range" min={1} max={1 / MINSTA_DEL} step={0.01} value={1 / u.del} onChange={(e) => zooma(Number(e.target.value))} className="w-full accent-[var(--m-ink)]" />
      </div>
      <button type="button" className="m-knapp m-bred" disabled={vantar || u.del > 0.995} onClick={() => void spara(false)}>
        {vantar ? "Sparar…" : "Spara"}
      </button>
      {bild.beskuren ? (
        <button type="button" className="m-knapp-tyst m-bred" disabled={vantar} onClick={() => void spara(true)}>
          Ångra beskärningen
        </button>
      ) : null}
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
    </div>
  );
}
