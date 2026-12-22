/**
 * Det som godkänns i en klubbs material (krav 8.4), utan server: bildformaten, nyhetsbrevet, texterna, produkternas
 * bilder, filmen, och varje AI-bild för sig. En AI-bild godkänns av en person innan mejlet till klubben kan skickas.
 */
export const GODKANN_FORMAT = ["story", "inlagg", "kvadrat", "banner", "affisch", "saljblad", "nyhetsbrev", "texter", "produktbilder", "film"] as const;
export type BasFormat = (typeof GODKANN_FORMAT)[number];
/** En AI-bild: slaget (i miljö eller av plagget) och klubbprodukten den visar. */
export type AiBildFormat = `aibild:${"miljo" | "plagg"}:${string}`;
export type GodkannFormat = BasFormat | AiBildFormat;

const AI_BILD = /^aibild:(miljo|plagg):([a-z0-9-]{1,40})$/;
export const aiBildFormat = (kind: "miljo" | "plagg", clubProductId: string): AiBildFormat => `aibild:${kind}:${clubProductId}`;
export function lasAiBildFormat(format: string): { kind: "miljo" | "plagg"; clubProductId: string } | null {
  const m = AI_BILD.exec(format);
  return m ? { kind: m[1] as "miljo" | "plagg", clubProductId: m[2] } : null;
}
export const isGodkannFormat = (v: unknown): v is GodkannFormat => typeof v === "string" && ((GODKANN_FORMAT as readonly string[]).includes(v) || AI_BILD.test(v));

/** Namnen som visas för formaten som inte är bildformat (bildformatens namn står i MEDIA_FORMAT). */
export const FORMAT_NAMN: Partial<Record<BasFormat, string>> = { nyhetsbrev: "Nyhetsbrev", texter: "Texter", produktbilder: "Produktbilder", film: "Film" };
export const AI_BILD_NAMN = { miljo: "AI-bild i miljö", plagg: "AI-bild av plagget" } as const;

/** Så liten del av en AI-bild får beskäras fram (lib/poc/beskar.ts), i andel av bredden: mindre än så blir den suddig. */
export const MINSTA_DEL = 0.4;
