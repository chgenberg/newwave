import { orderExcel } from "@/lib/b2b/excel";
import { ordrarFran } from "@/lib/b2b/insyn";
import { B2B_STATUSAR, type B2bStatus, listaOrdrar } from "@/lib/b2b/order";
import { far } from "@/lib/konto/atkomst";
import { excelSvar } from "@/lib/b2b/excelSvar";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Beställningarna som Excel, med samma urval som listan: personalen bolagets, säljaren sina klubbars, partnern och klubben sina egna. */
export async function GET(req: Request) {
  const vem = await ordrarFran(req);
  if (!vem) return new Response("Logga in med behörighet att se beställningarna.", { status: 401 });
  const s = new URL(req.url).searchParams.get("status") as B2bStatus | null;
  const status = s && B2B_STATUSAR.includes(s) ? s : undefined;
  const ordrar = await listaOrdrar({ companyId: vem.v.companyId, klubbar: vem.insyn, status, limit: 5000 });
  return excelSvar(await orderExcel(ordrar, { priser: far(vem.v, "priser") }), `bestallningar-${new Date().toISOString().slice(0, 10)}.xlsx`);
}
