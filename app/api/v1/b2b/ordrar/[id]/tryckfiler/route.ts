import { ordrarFran } from "@/lib/b2b/insyn";
import { namnzip } from "@/lib/b2b/namn";
import { hamtaOrder } from "@/lib/b2b/order";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Tryckfilerna för beställningens namn och nummer: en PDF per person och ett blad med vem som får vad. För personalen. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const vem = await ordrarFran(req);
  if (!vem) return new Response("Logga in med behörighet att se beställningarna.", { status: 401 });
  if (vem.insyn) return new Response("Tryckfilerna finns för personalen.", { status: 403 });
  const o = await hamtaOrder((await params).id, vem.v.companyId);
  if (!o) return new Response("Ordern finns inte.", { status: 404 });
  try {
    const zip = await namnzip(o);
    if (!zip) return new Response("Beställningen har inga namn eller nummer.", { status: 404 });
    return new Response(new Uint8Array(zip.data), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${o.number}-namn.zip"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("b2b/tryckfiler", o.number, e instanceof Error ? e.message : e);
    return new Response("Tryckfilerna gick inte att göra.", { status: 500 });
  }
}
