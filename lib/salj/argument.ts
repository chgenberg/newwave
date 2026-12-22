import { egenMedSku } from "@/lib/egna/lager";
import { TEKNIK_NAMN } from "@/lib/egna/typer";
import { nwgPlagg } from "@/lib/nwg/sortiment";
import { isNwgBase, nwgNr } from "@/lib/nwg/bas";
import { baseProduct, catalogProduct } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import type { Sprak } from "@/lib/sprak";
import { metodenPa, storlekstext } from "./texter";

/**
 * Säljargumenten (krav 8.1): korta punkter som en administratör skriver för en kollektion (designen) eller en produkt
 * (artikeln), en gång per bolag, och som sedan följer med i alla säljblad, kataloger och presentationer. Bara det som
 * någon har sparat visas. Utkastet är byggt av produktunderlaget – vikten, passformen, märkningen, storlekarna och
 * färgerna – och säger aldrig något som inte står där. Ingen AI.
 */
export const SLAG = ["kollektion", "produkt"] as const;
export type ArgumentSlag = (typeof SLAG)[number];
export const isArgumentSlag = (v: unknown): v is ArgumentSlag => SLAG.includes(v as ArgumentSlag);
export type Argument = { sv: string[]; de: string[] };
export const MAX_ARGUMENT = 6;
export const MAX_ARGUMENT_TECKEN = 120;

const rensa = (rader: string[]) => rader.map((r) => r.replace(/\s+/g, " ").replace(/^[-•*]\s*/, "").trim().slice(0, MAX_ARGUMENT_TECKEN)).filter(Boolean).slice(0, MAX_ARGUMENT);
export const argumentNyckel = (slag: ArgumentSlag, ref: string) => `${slag}:${ref}`;

/** Bolagets sparade argument: `kollektion:<design>` och `produkt:<artikelnummer>`. */
export async function argumenten(companyId: string): Promise<Map<string, Argument>> {
  const rader = await query<{ slag: ArgumentSlag; ref: string; sv: string[]; de: string[] }>("SELECT slag, ref, sv, de FROM sales_arguments WHERE company_id = $1", [companyId]);
  return new Map(rader.map((r) => [argumentNyckel(r.slag, r.ref), { sv: r.sv, de: r.de }]));
}

/** Sparar argumenten. Tomma på båda språken tar bort dem. Den som anropar har kontrollerat att designen är bolagets. */
export async function sparaArgument(companyId: string, slag: ArgumentSlag, ref: string, a: Argument, userId: string): Promise<Argument> {
  const ny = { sv: rensa(a.sv), de: rensa(a.de) };
  if (!ny.sv.length && !ny.de.length) await query("DELETE FROM sales_arguments WHERE company_id = $1 AND slag = $2 AND ref = $3", [companyId, slag, ref]);
  else
    await query(
      "INSERT INTO sales_arguments (company_id, slag, ref, sv, de, updated_by) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (company_id, slag, ref) DO UPDATE SET sv = $4, de = $5, updated_by = $6, updated_at = now()",
      [companyId, slag, ref, ny.sv, ny.de, userId],
    );
  return ny;
}

const PASSFORM: [RegExp, string, string][] = [
  [/regular fit/i, "Regular fit", "Regular Fit"],
  [/loose fit/i, "Loose fit", "Loose Fit"],
];

/** Fakta som går att läsa ur produktens namn: vikten, passformen, vem den är till för och märkningen New Wave anger. */
export function faktaUrNamnet(namn: string, sprak: Sprak): string[] {
  const de = sprak === "de";
  const vikt = /(\d{2,4})\s*gsm\b/i.exec(namn)?.[1];
  const passform = PASSFORM.find(([re]) => re.test(namn));
  const unisex = /\bunisex\b/i.test(namn);
  const junior = /\bjunior\b/i.test(namn);
  // Märkningen står i New Waves namn, t.ex. "(OCS-RCS)". Den skrivs ut med sitt fulla namn, inte som ett eget löfte.
  const standard = [/\bOCS\b/.test(namn) ? "Organic Content Standard (OCS)" : "", /\bRCS\b/.test(namn) ? "Recycled Claim Standard (RCS)" : ""].filter(Boolean);
  return [
    ...(vikt ? [de ? `Stoffgewicht ${vikt} g/m²` : `Tygets vikt ${vikt} g/m²`] : []),
    ...(passform || unisex || junior ? [[passform?.[de ? 2 : 1], unisex ? (passform ? "unisex" : "Unisex") : junior ? (de ? "Kindergrößen" : "Barnstorlekar") : ""].filter(Boolean).join(", ")] : []),
    ...(standard.length ? [de ? `New Wave gibt ${standard.join(" und ")} an` : `New Wave anger ${standard.join(" och ")}`] : []),
  ];
}

/** Ett utkast till argument för produkten, ur produktunderlaget. Tomt när underlaget inte säger något. */
export function argumentUtkast(sku: string, sprak: Sprak): string[] {
  const p = catalogProduct(sku);
  if (!p) return [];
  const de = sprak === "de";
  const egen = egenMedSku(sku);
  const bas = baseProduct(p);
  const nwg = bas && isNwgBase(bas) ? nwgPlagg(nwgNr(bas.id)) : null;
  const farger = nwg?.farger.length ?? egen?.data.farger.length ?? 0;
  const storlekar = nwg?.storlekar.map((s) => s.namn) ?? egen?.data.storlekar ?? p.sizes;
  const tekniker = [...new Set(egen?.data.ytor.flatMap((y) => metodenPa(TEKNIK_NAMN[y.teknik], sprak) ?? []) ?? [])];
  return rensa([
    ...faktaUrNamnet(nwg?.namn ?? p.name, sprak),
    ...(storlekar.length > 1 ? [`${de ? "Größen" : "Storlekar"} ${storlekstext(storlekar, sprak)}`] : []),
    ...(farger > 1 ? [de ? `${farger} Farben` : `Finns i ${farger} färger`] : []),
    ...(tekniker.length ? [`${de ? "Veredelung" : "Teknik"}: ${tekniker.join(", ")}`] : []),
    ...(p.kind === "halsduk" ? [de ? "Gestrickt mit Namen und Farben des Vereins" : "Stickad med klubbens namn och färger"] : []),
  ]);
}

/** Ett utkast för kollektionen: vad den består av, ur klubbens eller designens produkter. */
export function kollektionsUtkast(skus: string[], sprak: Sprak): string[] {
  const de = sprak === "de";
  const produkter = [...new Set(skus)].flatMap((s) => catalogProduct(s) ?? []);
  if (!produkter.length) return [];
  const plagg = produkter.filter((p) => p.kind === "plagg").length;
  const barn = produkter.some((p) => /\bjunior\b/i.test(p.name));
  const vuxen = produkter.some((p) => /\bunisex\b/i.test(p.name));
  return rensa([
    de ? `${produkter.length} Produkte mit demselben Design` : `${produkter.length} produkter med samma design`,
    ...(barn && vuxen ? [de ? "Größen für Kinder und Erwachsene" : "Storlekar för både barn och vuxna"] : []),
    ...(plagg ? [de ? "Jedes Teil in den Farben des Vereins" : "Varje plagg i klubbens färger"] : []),
  ]);
}

export type ArgumentRad = { slag: ArgumentSlag; ref: string; namn: string; antal: number; argument: Argument };
/** Kollektionerna och produkterna som är publicerade i någon av bolagets klubbar, med det som är skrivet om dem. */
export async function argumentRader(companyId: string): Promise<ArgumentRad[]> {
  const publicerade = (kolumner: string, grupp: string) =>
    query<{ ref: string; namn: string; antal: string }>(`SELECT ${kolumner}, count(DISTINCT c.club_id) AS antal FROM club_products c JOIN designs d ON d.id = c.design_id WHERE d.company_id = $1 AND c.status = 'publicerad' GROUP BY ${grupp} ORDER BY 2`, [companyId]);
  const [sparade, kollektioner, produkter] = await Promise.all([argumenten(companyId), publicerade("d.id AS ref, d.name AS namn", "d.id, d.name"), publicerade("c.sku AS ref, min(c.title) AS namn", "c.sku")]);
  const rad = (slag: ArgumentSlag, r: { ref: string; namn: string; antal: string }, namn: string): ArgumentRad => ({ slag, ref: r.ref, namn, antal: Number(r.antal), argument: sparade.get(argumentNyckel(slag, r.ref)) ?? { sv: [], de: [] } });
  return [...kollektioner.map((r) => rad("kollektion", r, r.namn)), ...produkter.map((r) => rad("produkt", r, catalogProduct(r.ref)?.name ?? r.namn)).sort((a, b) => a.namn.localeCompare(b.namn, "sv"))];
}
