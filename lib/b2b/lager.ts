import { releaseStock, reserveStock } from "@/lib/poc/hub/stock";
import type { B2bOrder } from "./order";

/**
 * Ordern i lagret: räknas av när den är bekräftad, så att två ordrar inte lovar bort samma plagg, och lämnas tillbaka
 * när den avbryts eller nekas. Avräkningen gäller tills New Wave rapporterar ett nytt saldo (lib/poc/hub/stock.ts).
 * `ny` räknar av på nytt från nu: raderna kan ha rättats, och när ordern skickas börjar tiden om. Körs aldrig inne i en
 * transaktion. Ett fel här stoppar aldrig ordern.
 */
export async function raknaLagret(o: Pick<B2bOrder, "number" | "rader">, av: boolean, ny = false) {
  const ref = `b2b-${o.number}`;
  try {
    if (!av || ny) await releaseStock(ref);
    if (av) await reserveStock(o.rader.map((r) => ({ sku: r.sku, size: r.size ?? undefined, qty: r.qty, ...(r.plagg.farg ? { color: { hex: r.plagg.farg.hex, name: r.plagg.farg.namn } } : {}) })), ref);
  } catch (e) {
    console.error("b2b/lager", o.number, e instanceof Error ? e.message : e);
  }
}
