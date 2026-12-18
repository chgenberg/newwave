import { clientIp, createLimiter, envInt } from "./demoLimit";

/**
 * Spärrar för AI-rutter som alla med demolösenordet når (MerchStudio, autopiloten, varumärkesanalysen, supporten).
 * Varje anrop kostar pengar, så antalet per besökare och timme är begränsat, och lika så totalen. Gränserna går att
 * ändra med AI_<NAMN>_PER_IP_HOUR och AI_<NAMN>_GLOBAL_HOUR. Samma slag av spärr som halsduksagentens (lib/scarfLimit.ts).
 */

const HOUR = 60 * 60_000;
const limiter = (name: string, perKey: number, global: number) =>
  createLimiter(() => ({ perKey: envInt(`AI_${name}_PER_IP_HOUR`, perKey), global: envInt(`AI_${name}_GLOBAL_HOUR`, global), windowMs: HOUR }));

const LIMITS = {
  /** Textmodellen: koncept, texter, granskning, nyheter, signaler, analyser, svar. */
  text: { take: limiter("TEXT", 60, 600), error: "Agenten har fått många frågor den senaste timmen. Försök igen om en stund." },
  /** Bildmodellen: motiv och fotografier. */
  bild: { take: limiter("BILD", 20, 150), error: "Bildmodellen har ritat många bilder den senaste timmen. Försök igen om en stund." },
  /** Matchresultatet: koncept, upp till tre motiv och ett sms. */
  match: { take: limiter("MATCH", 6, 30), error: "Många matchresultat har kommit in den senaste timmen. Försök igen om en stund." },
};

export type AiSparr = keyof typeof LIMITS;

/** Svaret att skicka när gränsen är nådd, annars null. */
export function aiSparr(req: Request, vad: AiSparr): Response | null {
  const verdict = LIMITS[vad].take.take(clientIp(req));
  if (verdict.ok) return null;
  return Response.json({ error: LIMITS[vad].error }, { status: 429, headers: { "Retry-After": String(verdict.retryAfterSec) } });
}
