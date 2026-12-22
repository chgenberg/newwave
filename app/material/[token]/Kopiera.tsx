"use client";

import { useState } from "react";
import { delatTexter } from "@/lib/delat/texter";
import type { Sprak } from "@/lib/sprak";

/** Kopierar texten och säger till att den är kopierad. */
export function Kopiera({ text, sprak = "sv" }: { text: string; sprak?: Sprak }) {
  const [klar, setKlar] = useState(false);
  return (
    <button
      type="button"
      className="m-knapp-tyst m-liten"
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setKlar(true);
          setTimeout(() => setKlar(false), 1600);
        })
      }
    >
      {klar ? delatTexter(sprak).kopierad : delatTexter(sprak).kopiera}
    </button>
  );
}
