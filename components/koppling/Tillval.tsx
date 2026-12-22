"use client";

import { useState, useTransition } from "react";
import { tillvalAction } from "@/components/nwg/actions";

/** Brytaren för fälten som New Wave inte har beskrivit: av från början. */
export function Tillval({ pa }: { pa: boolean }) {
  const [vantar, starta] = useTransition();
  const [lage, setLage] = useState(pa);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={lage}
      aria-label="Skicka version och färger"
      className="m-brytare"
      disabled={vantar}
      data-tillval
      onClick={() =>
        starta(async () => {
          if (!(await tillvalAction(!lage)).error) setLage(!lage);
        })
      }
    />
  );
}
