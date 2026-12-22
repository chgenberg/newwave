import { INBYGGDA_KATEGORIER } from "@/lib/egna/typer";

/**
 * Produktkategorierna i översikten och dashboarden (New Waves krav 5.1): textil, kepsar, mössor, halsdukar och
 * hårdvaror. Kategorin läses ur produktens namn, eftersom New Waves katalog inte har något kategorifält; halsduken är
 * alltid en halsduk. Samma regler som SQL-uttryck (`KATEGORI_SQL`) och i TypeScript (`kategori`), så att filter och
 * listor säger samma sak.
 */

export const KATEGORIER = ["textil", "kepsar", "mossor", "halsdukar", "hardvaror", "ovrigt"] as const;
export type Kategori = (typeof KATEGORIER)[number];

export const KATEGORI_NAMN: Record<Kategori, string> = {
  textil: "Textil",
  kepsar: "Kepsar",
  mossor: "Mössor",
  halsdukar: "Halsdukar",
  hardvaror: "Hårdvaror",
  ovrigt: "Övrigt",
};

export const isKategori = (v: unknown): v is Kategori => KATEGORIER.includes(v as Kategori);

/** Ordningen spelar roll: den första regeln som passar gäller (en "keps-tröja" finns inte, men en "mössa med tofs" är en mössa). */
const REGLER: [Kategori, string[]][] = [
  ["halsdukar", ["halsduk", "scarf"]],
  ["kepsar", ["keps", "cap", "snapback", "trucker"]],
  ["mossor", ["mössa", "beanie", "toque"]],
  ["hardvaror", ["flaska", "bottle", "mugg", "mug", "termos", "thermos", "kopp", "paraply", "umbrella", "handduk", "towel", "nyckelring", "keyring"]],
  ["textil", ["t-shirt", "tee", "tröja", "shirt", "hood", "sweat", "crew", "jacka", "jacket", "väst", "vest", "byxa", "byxor", "jogging", "pants", "shorts", "tights", "strumpor", "sock", "piké", "polo", "linne", "tank", "kasse", "tote", "väska", "bag", "overall", "fleece", "zip"]],
];

/** Kategorin för en produkt: halsduken efter sin sort, annars efter namnet. */
export function kategori(kind: string, namn: string): Kategori {
  if (kind === "halsduk") return "halsdukar";
  const n = namn.toLowerCase();
  for (const [k, ord] of REGLER) if (ord.some((o) => n.includes(o))) return k;
  return "ovrigt";
}

const sqlText = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * Samma regler som SQL, för uttrycken `kind` och `namn` (t.ex. `cp.kind` och produktens namn). Med `sku` får bolagens
 * egna produkter (lib/egna) gruppen som deras kategori hör till, vad de än heter.
 */
export function kategoriSql(kind: string, namn: string, sku?: string): string {
  const fall = REGLER.map(([k, ord]) => `WHEN ${ord.map((o) => `position(${sqlText(o)} in lower(${namn})) > 0`).join(" OR ")} THEN ${sqlText(k)}`).join(" ");
  const efterNamn = `CASE WHEN ${kind} = 'halsduk' THEN 'halsdukar' ${fall} ELSE 'ovrigt' END`;
  return sku ? `coalesce(${egenGruppSql(sku)}, ${efterNamn})` : efterNamn;
}

const egenGruppSql = (sku: string) => {
  const inbyggda = INBYGGDA_KATEGORIER.map((k) => `WHEN ${sqlText(k.id)} THEN ${sqlText(k.grupp)}`).join(" ");
  return `(SELECT CASE ep.data->>'kategori' ${inbyggda} ELSE (SELECT pk.grupp FROM produktkategorier pk WHERE pk.company_id = ep.company_id AND pk.id = ep.data->>'kategori') END FROM egna_produkter ep WHERE lower(ep.sku) = lower(${sku}))`;
};

/** Bolagets egen produkt är dold (lib/egna/lager.ts, `doljEgen`): den säljs inte, fast klubbprodukten står som publicerad. */
export const doldEgenSql = (sku: string) => `EXISTS (SELECT 1 FROM egna_produkter ep WHERE lower(ep.sku) = lower(${sku}) AND ep.dold)`;
