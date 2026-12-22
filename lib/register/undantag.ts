import { tillatnaKlubbar } from "@/lib/konto/repo";
import { registerIndex } from "@/lib/newwave/clubRegistry";
import { VECTOR_LABEL, type VectorKind } from "@/lib/newwave/clubVector";
import { ogranskadeKlubbar, type RegistryRow, registryClubs } from "@/lib/poc/build";
import { query } from "@/lib/poc/db";
import { andradeProdukter, faltText } from "@/lib/poc/gorOm";
import type { Typsnitt } from "./profil";
import type { Falt } from "./ritklubb";
import { klubbensTypsnitt } from "./typsnitt";
import type { Land, Typ } from "./typer";

/**
 * Undantagen i ett svep (New Waves krav U2 4.3): klubbarna som saknar något eller väntar på någon, samlade att arbeta
 * av, med det som behövs för att åtgärda dem direkt på raden.
 */

export const SLAG = ["marke", "granska", "stoppad", "andrade", "typsnitt", "smeknamn", "farger"] as const;
export type Slag = (typeof SLAG)[number];
export const SLAG_NAMN: Record<Slag, string> = { marke: "Saknar märke", granska: "Väntar på granskning", stoppad: "Stoppade", andrade: "Ändrade uppgifter", typsnitt: "Saknar typsnitt", smeknamn: "Saknar smeknamn", farger: "Saknar färger" };
export const isSlag = (v: unknown): v is Slag => SLAG.includes(v as Slag);

export type Undantag = {
  id: string;
  /** Radens nyckel: en klubb kan ha flera stoppade tryck eller typsnitt. */
  nyckel: string;
  namn: string;
  logga: string;
  typ: Typ;
  land: Land;
  ort: string;
  skal: string;
  /** Typsnittet som saknas. */
  typsnitt?: string;
  /** Publicerade produkter att göra om. */
  antal?: number;
  /** Adressen till flödet med designen och klubben valda, för ett stoppat tryck. */
  flode?: string;
  /** Avvisad i klubbregistret. */
  avvisad?: boolean;
  /** Produkter som ligger kvar i den avvisade klubbens shop. */
  iShoppen?: number;
};
export type Undantagslista = { rader: Undantag[]; totalt: number; antal: Record<Slag, number> };

type Rad = { club_id: string; status: string; source: string; mark_hash: string | null; mark_url: string | null; note: string | null; fonts: Typsnitt | null; utan_farger: boolean; problem: string | null; vektor: boolean };
type Stopp = { design_id: string; clubId: string; sku: string; title: string; yta: string; farg: string; skal?: string };

/** Trycken bildgranskaren stoppade de senaste 90 dagarna och som inte har publicerats sedan dess, det senaste per klubb och plagg. */
async function stoppade(bolag: string): Promise<Stopp[]> {
  const rader = await query<{ design_id: string; x: Omit<Stopp, "design_id"> }>(
    `SELECT DISTINCT ON (e.design_id, x->>'clubId', x->>'sku') e.design_id, x
     FROM design_events e CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.detalj->'exempel') = 'array' THEN e.detalj->'exempel' ELSE '[]'::jsonb END) x
     WHERE e.handelse = 'stoppad' AND e.company_id = $1 AND e.at > now() - interval '90 days' AND e.design_id IN (SELECT id FROM designs WHERE company_id = $1)
       AND NOT EXISTS (SELECT 1 FROM club_products p WHERE p.design_id = e.design_id AND p.club_id = x->>'clubId' AND p.sku = x->>'sku' AND p.status = 'publicerad')
     ORDER BY e.design_id, x->>'clubId', x->>'sku', e.at DESC`,
    [bolag],
  );
  return rader.map((r) => ({ design_id: r.design_id, ...r.x }));
}

/** Listan för ett slag, och hur många varje slag har. `alla`: också klubbar som bolaget inte arbetar med (för smeknamnen). */
export async function undantag(f: { bolag: string; slag: Slag; q?: string; alla?: boolean; limit?: number }): Promise<Undantagslista> {
  const klubbar = await registryClubs(f.bolag);
  const [{ rader: vantar, lage }, index, rader, produkter, andrade, stopp] = await Promise.all([
    ogranskadeKlubbar(new Set(klubbar.map((k) => k[0]))),
    registerIndex(),
    query<Rad>(
      `SELECT r.club_id, r.status, r.source, r.mark_hash, r.mark_url, r.note, r.fonts,
         (coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(r.colors) = 'array' THEN r.colors END), 0) = 0 AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(r.reg_colors) = 'array' THEN r.reg_colors END), 0) = 0) AS utan_farger,
         m.problem, (m.svg IS NOT NULL) AS vektor
       FROM club_registry r LEFT JOIN club_marks m ON m.club_id = r.club_id AND m.hash = r.mark_hash`,
    ),
    query<{ club_id: string; live: number }>("SELECT club_id, count(*) FILTER (WHERE status = 'publicerad')::int AS live FROM club_products WHERE status IN ('publicerad', 'utkast', 'godkand') AND design_id IN (SELECT id FROM designs WHERE company_id = $1) GROUP BY club_id", [f.bolag]),
    andradeProdukter({ bolag: f.bolag }),
    stoppade(f.bolag),
  ]);
  const vektor = new Map(index?.items.map((c) => [c.id, c.vector?.k]) ?? []);
  const arbetar = new Map(produkter.map((p) => [p.club_id, p.live]));
  const reg = new Map(rader.map((r) => [r.club_id, r]));
  // Avvisade klubbar finns inte i klubbvalet: deras rad kommer ur databasen.
  const avvisade = await query<{ club_id: string; namn: string; kind: Typ; country: Land; ort: string | null; logga: boolean; source: string }>(
    "SELECT club_id, coalesce(name, reg_name, club_id) AS namn, kind, country, coalesce(city, reg_municipality) AS ort, (logo IS NOT NULL) AS logga, source FROM club_registry WHERE status = 'avvisad'",
  );
  const kanda = new Map<string, Omit<Undantag, "skal" | "nyckel">>();
  const av = (r: RegistryRow) => ({ id: r[0], namn: r[1], logga: r[10] || (vektor.has(r[0]) ? `/api/v1/newwave/registry/${r[0]}/logo.png?v=${r[6]}` : ""), typ: r[11], land: r[12] as Land, ort: r[3] });
  for (const r of [...klubbar, ...vantar]) kanda.set(r[0], av(r));
  for (const a of avvisade) kanda.set(a.club_id, { id: a.club_id, namn: a.namn, logga: a.logga ? `/api/v1/register/${a.club_id}/logga` : a.source === "register" ? `/api/v1/newwave/registry/${a.club_id}/logo.png` : "", typ: a.kind, land: a.country, ort: a.ort ?? "" });
  const far = new Set(await tillatnaKlubbar(f.bolag, [...kanda.keys()]));

  const listor: Record<Slag, Undantag[]> = { marke: [], granska: [], stoppad: [], andrade: [], typsnitt: [], smeknamn: [], farger: [] };
  const lagg = (slag: Slag, id: string, skal: string, mer: Partial<Undantag> = {}) => {
    const k = kanda.get(id);
    if (k && far.has(id)) listor[slag].push({ ...k, skal, nyckel: `${slag} ${id}`, ...mer });
  };
  for (const r of [...klubbar, ...vantar]) {
    const [id, , , , , , , , valbar, smeknamn] = r;
    const d = reg.get(id);
    const egen = Boolean(d && d.source !== "register");
    if (valbar !== "1" && lage[id] !== "vantar") lagg("marke", id, d?.problem ?? (d?.mark_url ? "Adress till märket finns i importen" : egen ? "Inget märke uppladdat" : VECTOR_LABEL[(vektor.get(id) as VectorKind) ?? "ovrigt"].title));
    if (d && (d.status === "andrad" || (d.status === "ny" && (egen || d.mark_hash)))) lagg("granska", id, d.status === "andrad" ? "Ändrad sedan den godkändes" : egen ? "Ny i registret" : "Nytt märke");
    if (!smeknamn && (f.alla || egen || arbetar.has(id))) lagg("smeknamn", id, "Inget smeknamn");
    if (d ? d.utan_farger : false) lagg("farger", id, "Inga färger");
    for (const saknas of d?.fonts ? (await klubbensTypsnitt(d.fonts, f.bolag)).saknas : []) lagg("typsnitt", id, saknas, { typsnitt: saknas, nyckel: `typsnitt ${id} ${saknas}` });
  }
  for (const a of avvisade) lagg("stoppad", a.club_id, reg.get(a.club_id)?.note ? `Avvisad: ${reg.get(a.club_id)!.note}` : "Avvisad i registret", { avvisad: true, ...(arbetar.get(a.club_id) ? { iShoppen: arbetar.get(a.club_id) } : {}) });
  for (const s of stopp)
    lagg("stoppad", s.clubId, [s.title, s.farg, s.yta, s.skal].filter(Boolean).join(" · "), {
      nyckel: `stoppad ${s.design_id} ${s.clubId} ${s.sku}`,
      flode: `/newwave/craft/klubbkollektion?${new URLSearchParams({ design: s.design_id, produkter: s.sku, klubbar: s.clubId })}`,
    });
  const perKlubb = new Map<string, { antal: number; falt: Set<Falt> }>();
  for (const a of andrade) {
    const k = perKlubb.get(a.clubId) ?? { antal: 0, falt: new Set<Falt>() };
    k.antal++;
    a.falt.forEach((x) => k.falt.add(x));
    perKlubb.set(a.clubId, k);
  }
  for (const [id, k] of perKlubb) lagg("andrade", id, `${faltText([...k.falt]).replace(/^./, (c) => c.toUpperCase())} · ${k.antal} ${k.antal === 1 ? "produkt" : "produkter"}`, { antal: k.antal });

  const sok = f.q?.trim().toLowerCase();
  const traffar = listor[f.slag].filter((u) => !sok || `${u.namn} ${u.ort} ${u.skal}`.toLowerCase().includes(sok));
  // Klubbarna bolaget redan arbetar med först, sedan de egna, sedan i namnordning.
  const vikt = (u: Undantag) => (arbetar.has(u.id) ? 0 : reg.get(u.id)?.source !== "register" ? 1 : 2);
  traffar.sort((a, b) => vikt(a) - vikt(b) || a.namn.localeCompare(b.namn, "sv"));
  return { rader: traffar.slice(0, f.limit ?? 50), totalt: traffar.length, antal: Object.fromEntries(SLAG.map((s) => [s, listor[s].length])) as Record<Slag, number> };
}
