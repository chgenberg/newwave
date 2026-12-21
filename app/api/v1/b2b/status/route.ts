import { z } from "zod";
import { type EfterSkickad, rensaSparning, uppdateraStatus } from "@/lib/b2b/status";
import { B2bError } from "@/lib/b2b/order";
import { keyOk } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";

/** Orderflödets lägen, i samma språk som ordern vi skickar (lib/b2b/flode.ts). */
const LAGE: Record<string, EfterSkickad> = { received: "skickad", in_production: "behandlas", shipped: "pa_vag", delivered: "levererad", rejected: "avvikelse", cancelled: "avbruten" };

const Body = z.object({
  /** Ordernumret vi skickade, "B-100001". */
  order: z.string().regex(/^B-\d{4,12}$/),
  status: z.enum(["received", "in_production", "shipped", "delivered", "rejected", "cancelled"]),
  /** Beskedets eget id: samma id två gånger räknas en gång. */
  eventId: z.string().min(1).max(200).optional(),
  occurredAt: z.string().max(40).optional(),
  message: z.string().max(2000).optional(),
  /** Orderns nummer hos New Wave. */
  reference: z.string().max(200).optional(),
  tracking: z.object({ carrier: z.string().max(200).optional(), number: z.string().max(200).optional(), url: z.string().max(1000).optional() }).optional(),
});

/**
 * New Waves besked om en order efter att den skickats: mottagen, i produktion, på väg (med spårning), levererad, nekad
 * eller avbruten. Nyckeln står i `x-api-key` eller som `Authorization: Bearer`, och sätts i `NWG_B2B_STATUS_KEY`; utan
 * den är vägen stängd. Personalen kan i stället sätta läget för hand på orderns sida.
 */
export async function POST(req: Request) {
  const given = req.headers.get("x-api-key") ?? /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!keyOk(given, process.env.NWG_B2B_STATUS_KEY || null)) return Response.json({ error: "Fel eller saknad nyckel." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Beskedet behöver order (B-…) och status (received, in_production, shipped, delivered, rejected eller cancelled)." }, { status: 400 });
  const b = parsed.data;
  const at = b.occurredAt ? new Date(b.occurredAt) : undefined;
  if (at && Number.isNaN(at.getTime())) return Response.json({ error: "occurredAt är inget datum." }, { status: 400 });
  try {
    const r = await uppdateraStatus({
      number: b.order,
      status: LAGE[b.status],
      text: b.message,
      sparning: rensaSparning({ transportor: b.tracking?.carrier, nummer: b.tracking?.number, lank: b.tracking?.url }),
      referens: b.reference,
      kalla: "flode",
      eventKey: b.eventId ? `${b.order}:${b.eventId}` : undefined,
      // En tid i framtiden (fel klocka) räknas som nu.
      at: at && at.getTime() <= Date.now() ? at : undefined,
    });
    return Response.json({ order: r.number, status: Object.entries(LAGE).find(([, s]) => s === r.status)?.[0] ?? r.status, changed: r.andrad, ...(r.dubblett ? { duplicate: true } : {}) });
  } catch (e) {
    if (e instanceof B2bError) return Response.json({ error: e.message }, { status: e.status });
    console.error("b2b/status", e instanceof Error ? e.message : e);
    return Response.json({ error: "Beskedet kunde inte sparas. Försök igen." }, { status: 500 });
  }
}
