import { orderExcel } from "@/lib/b2b/excel";
import { excelSvar } from "@/lib/b2b/excelSvar";
import { ordrarFran } from "@/lib/b2b/insyn";
import { hamtaOrder } from "@/lib/b2b/order";
import { far } from "@/lib/konto/atkomst";

export const dynamic = "force-dynamic";

/** En beställning som Excel, för den som får se den. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const vem = await ordrarFran(req);
  if (!vem) return new Response("Logga in med behörighet att se beställningarna.", { status: 401 });
  const o = await hamtaOrder((await params).id, vem.v.companyId, vem.insyn);
  if (!o) return new Response("Ordern finns inte.", { status: 404 });
  return excelSvar(await orderExcel([o], { priser: far(vem.v, "priser") }), `${o.number}.xlsx`);
}
