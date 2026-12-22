import { SITE } from "@/lib/newwave/site";

/**
 * Sajtens adress i länkarna som lämnar den: orderstatusen, produktflödet, godkännandet. I produktion, och när
 * `SITE_URL` är satt, är det den inställda adressen och aldrig anropets egna rubriker (`Host`, `X-Forwarded-Host`),
 * som den som anropar kan sätta till vad som helst. Lokalt gäller adressen man öppnat, så att vilken port som helst går.
 */
export function publicOrigin(req: Request) {
  if (process.env.NODE_ENV === "production" || process.env.SITE_URL?.trim()) return SITE;
  const host = req.headers.get("host");
  return host ? `${host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https"}://${host}` : new URL(req.url).origin;
}

export const internalOrigin = (req: Request) => `http://127.0.0.1:${process.env.PORT ?? (new URL(req.url).port || 3000)}`;
