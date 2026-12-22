/**
 * EU-kommissionens ikoner för AI-märkning (public/ai-ikoner, källan och villkoren i KALLA.md). Filerna är
 * kommissionens egna, oförändrade; `ruta` är ikonens kanter i filen, som har luft runt om. Utan importer, så att både
 * gränssnittet (components/newwave/AiMarke.tsx) och bilderna (lib/ai/etikettBild.ts) läser samma uppgifter.
 */
export type EuIkon = "bas" | "genererad" | "andrad";

type Ruta = { x: number; y: number; w: number; h: number };
export const EU_IKON: Record<EuIkon, { fil: string; hel: [number, number]; ruta: Ruta; betyder: string }> = {
  /** Basikonen: AI är inblandat, och texten bredvid säger hur. */
  bas: { fil: "eu-ai", hel: [566.93, 566.93], ruta: { x: 89.3, y: 100.7, w: 365.5, h: 365.5 }, betyder: "AI" },
  /** "AI GENERATED": hela bilden är gjord av AI. */
  genererad: { fil: "eu-ai-genererad", hel: [1789.84, 566.93], ruta: { x: 207.3, y: 144.3, w: 1384.4, h: 266.6 }, betyder: "AI-genererad" },
  /** "AI MODIFIED": AI har ändrat en del av något som fanns. */
  andrad: { fil: "eu-ai-andrad", hel: [1700.79, 566.93], ruta: { x: 231, y: 144.3, w: 1230.9, h: 266.6 }, betyder: "AI-ändrad" },
};

export const ikonFil = (ikon: EuIkon, farg: "svart" | "vit" = "vit") => `/ai-ikoner/${EU_IKON[ikon].fil}-${farg}.svg`;
/** Ikonens bredd när den ritas `h` hög. */
export const ikonBredd = (ikon: EuIkon, h: number) => (EU_IKON[ikon].ruta.w / EU_IKON[ikon].ruta.h) * h;
