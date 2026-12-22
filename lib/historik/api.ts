import { historikFran } from "./nycklar";
import { lasPeriod } from "./period";
import { lasMarkor, type Sidval } from "./rader";

/**
 * Historik-API:ets svar (docs/historik-api.yaml): en sida rader i tidsordning, äldst först, och markören till nästa.
 * `nasta` finns alltid när något har lästs, också på sista sidan: den som hämtar varje natt sparar den och fortsätter
 * där nästa gång.
 */

/** Så här gamla är de nyaste raderna: en händelse som skrivs just nu kan annars hamna före en rad som redan lästs. */
const KLART_EFTER_MS = 5_000;

export async function historiksida<R extends { markor: string }>(req: Request, hamta: (bolag: string, v: Sidval) => Promise<{ rader: R[]; fler: boolean }>, visa: (r: R) => object): Promise<Response> {
  const vem = await historikFran(req);
  if (vem instanceof Response) return vem;
  const q = new URL(req.url).searchParams;
  const p = lasPeriod(q);
  if ("fel" in p) return Response.json({ error: p.fel }, { status: 400 });
  const efter = q.get("efter");
  if (efter && !lasMarkor(efter)) return Response.json({ error: "Markören i efter går inte att läsa. Använd nasta från förra svaret." }, { status: 400 });
  const max = q.get("max") ? Number(q.get("max")) : 100;
  if (!Number.isInteger(max) || max < 1 || max > 1000) return Response.json({ error: "max är ett heltal mellan 1 och 1000." }, { status: 400 });
  const senast = new Date(Date.now() - KLART_EFTER_MS);
  try {
    const { rader, fler } = await hamta(vem.companyId, { fran: p.fran, till: p.till && p.till < senast ? p.till : senast, efter, max });
    return Response.json({ rader: rader.map(visa), fler, nasta: rader.at(-1)?.markor ?? efter ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("historik/api", e instanceof Error ? e.message : e);
    return Response.json({ error: "Historiken går inte att läsa just nu." }, { status: 500 });
  }
}
