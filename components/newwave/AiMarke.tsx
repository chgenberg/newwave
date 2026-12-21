import { AI_ETIKETT } from "@/lib/ai/etikett";
import { EU_IKON, type EuIkon, ikonBredd, ikonFil } from "@/lib/ai/ikoner";
import type { Markning } from "@/lib/ai/lage";

/** EU:s ikon för AI-märkning (public/ai-ikoner), beskuren till sina kanter. Texten bredvid läses upp, så ikonen är tyst. */
export function AiIkon({ ikon = "bas", farg = "vit", h = 14 }: { ikon?: EuIkon; farg?: "svart" | "vit"; h?: number }) {
  const { hel, ruta } = EU_IKON[ikon];
  return (
    <svg viewBox={`${ruta.x} ${ruta.y} ${ruta.w} ${ruta.h}`} width={ikonBredd(ikon, h)} height={h} className="flex-none" aria-hidden>
      <image href={ikonFil(ikon, farg)} width={hel[0]} height={hel[1]} />
    </svg>
  );
}

/**
 * AI-märkningen av en bild (leverantörssvaret 5.2.2 och 5.2.5) med bolagets inställningar. `plats` "i" ligger nere
 * till vänster i bilden (föräldern är position: relative, som m-bild); "under" står under bilden. Var och en visas
 * bara när inställningen säger den platsen. `alltid` visar den oavsett inställningen: för bilder i miniatyr, där
 * märkningen som är inbränd i filen är för liten att läsa.
 */
export function AiMarke({ m, plats = "i", text, ikon = "bas", alltid }: { m: Markning; plats?: "i" | "under"; text?: string; ikon?: EuIkon; alltid?: boolean }) {
  if (!alltid && m.placering !== plats) return null;
  const t = text ?? (m.text || AI_ETIKETT);
  return plats === "i" ? (
    <span className="m-ai">
      {m.ikon ? <AiIkon ikon={ikon} /> : null}
      {t}
    </span>
  ) : (
    <span className="m-ai-under">
      {m.ikon ? <AiIkon ikon={ikon} farg="svart" /> : null}
      {t}
    </span>
  );
}
