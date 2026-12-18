"use client";

import { useState } from "react";

/** Kopierar texten och säger till att den är kopierad. */
export function Kopiera({ text }: { text: string }) {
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
      {klar ? "Kopierad" : "Kopiera"}
    </button>
  );
}
