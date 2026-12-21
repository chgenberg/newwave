import { insynFor, iPortalen } from "@/lib/b2b/insyn";
import { klubbarMedSortiment, type SortimentRad, sortiment } from "@/lib/b2b/order";
import { type Behorig, far } from "@/lib/konto/atkomst";

/**
 * Den inloggade i portalen, ordrarna den ser (`insyn`) och klubbarna den når: de egna eller företagets för den med
 * klubbspärr, annars bolagets.
 */
export async function portalen(till: string) {
  const v = await iPortalen(till);
  const insyn = await insynFor(v);
  const klubbar = await klubbarMedSortiment(v.companyId, insyn?.klubbar);
  return { v, insyn, sparr: insyn?.klubbar, klubbar };
}

/** Sortimentet med priserna för `kundId`, eller utan priser för den som inte får se dem: de lämnar aldrig servern. */
export async function sortimentFor(v: Behorig, clubId: string, kundId?: string | null): Promise<SortimentRad[]> {
  const s = await sortiment(v.companyId, clubId, { kundId, partner: v.roll === "partner" });
  return far(v, "priser") ? s : s.map((r) => ({ ...r, pris: null, kalla: "saknas" }));
}
