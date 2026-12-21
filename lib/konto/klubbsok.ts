import { klubbarMedSortiment } from "@/lib/b2b/order";
import { sok } from "@/components/newwave/mall/grupper";
import { registryClubs } from "@/lib/poc/build";
import { tillatnaKlubbar } from "./repo";

/**
 * Klubbarna att välja bland när en användare, en kund eller ett bolag kopplas till klubbar: hela klubbregistret, inte
 * bara klubbarna som redan har en publicerad produkt. Sökningen görs på servern; registret har tusentals klubbar.
 */
export type KlubbTraff = { id: string; namn: string; ort: string };

async function alla(companyId: string): Promise<KlubbTraff[]> {
  const ut = new Map((await registryClubs()).map((r) => [r[0], { id: r[0], namn: r[1], ort: r[3] || r[2] }]));
  // Klubbar med sortiment som inte står i registret (t.ex. bolagets egna demoklubbar).
  for (const k of await klubbarMedSortiment(companyId)) if (!ut.has(k.id)) ut.set(k.id, { id: k.id, namn: k.namn, ort: "" });
  return [...ut.values()];
}

/** Träffarna för sökningen, bolagets klubbar först. `inomBolaget`: bara klubbarna bolaget får arbeta med. */
export async function sokKlubb(companyId: string, q: string, inomBolaget = true, limit = 40): Promise<KlubbTraff[]> {
  if (q.trim().length < 2) return [];
  const traffar = sok(await alla(companyId), q, (k) => [k.namn, k.ort]);
  const far = inomBolaget ? new Set(await tillatnaKlubbar(companyId, traffar.map((k) => k.id))) : null;
  const borjar = q.trim().toLowerCase();
  return traffar
    .filter((k) => !far || far.has(k.id))
    .sort((a, b) => Number(b.namn.toLowerCase().startsWith(borjar)) - Number(a.namn.toLowerCase().startsWith(borjar)) || a.namn.localeCompare(b.namn, "sv"))
    .slice(0, limit);
}

/** Klubbarna i `ids` som finns: i registret eller med ett sortiment i bolaget. */
export async function klubbarSomFinns(companyId: string, ids: string[]): Promise<string[]> {
  const med = new Set((await alla(companyId)).map((k) => k.id));
  return [...new Set(ids)].filter((id) => med.has(id));
}

/** Namnen på klubbarna; en klubb som inte finns längre visas med sitt id. */
export async function klubbarnasNamn(companyId: string, ids: string[]): Promise<Map<string, KlubbTraff>> {
  if (!ids.length) return new Map();
  const med = new Map((await alla(companyId)).map((k) => [k.id, k]));
  return new Map([...new Set(ids)].map((id) => [id, med.get(id) ?? { id, namn: id, ort: "" }]));
}
