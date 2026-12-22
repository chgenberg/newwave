import type { Insyn } from "@/lib/b2b/insyn";
import { klubbarMedSortiment, sortiment } from "@/lib/b2b/order";
import { doldaEgna } from "@/lib/egna/lager";
import { VisaFel } from "@/lib/fel";
import { kunder } from "@/lib/konto/kund";
import { newId, query } from "@/lib/poc/db";
import { farForslag, forslagetsUnderlag, hamtaForslag } from "@/lib/forslag/forslag";
import { rita } from "./rita";
import { type Dokumentsida, type Dokumentslag, dokumentsidor, isDokumentslag, rensaSidval, sidforslag, type Sidval, SLAG_NAMN, valdaKorningar } from "./sidor";
import { saljTexter } from "./texter";
import { isPrisslag, klubbarnasUnderlag, type Klubbval, type Prisslag, type Underlag } from "./underlag";
import type { Yta } from "./yta";

/**
 * Säljmaterialets dokument (krav 8.1 och 14.3): ett säljblad för en klubb, en katalog över flera eller en presentation,
 * ur klubbarnas publicerade produkter eller ur ett förslag. Dokumentet sparar valen; innehållet läses när det visas.
 */
export type Kalla = { klubbar: Klubbval[] } | { forslag: string };
export type Dokument = { id: string; companyId: string; slag: Dokumentslag; titel: string; klubbar: string[]; kalla: Kalla; sidor: Sidval[]; pris: Prisslag; skapadAv: string; skapare: string; epost: string; kundId: string | null; createdAt: string; updatedAt: string };

/** Så många klubbar ryms i en katalog, och så många produkter per klubb. */
export const MAX_KLUBBAR = 60;
export const MAX_PRODUKTER = 120;

const tid = (v: unknown) => new Date(v as string).toISOString();
function till(r: Record<string, unknown>): Dokument {
  const k = (r.kalla ?? {}) as { klubbar?: Klubbval[]; forslag?: string };
  return {
    id: String(r.id),
    companyId: String(r.company_id),
    slag: isDokumentslag(r.slag) ? r.slag : "blad",
    titel: String(r.titel),
    klubbar: (r.club_ids as string[]) ?? [],
    kalla: k.forslag ? { forslag: k.forslag } : { klubbar: k.klubbar ?? [] },
    sidor: rensaSidval(r.sidor),
    pris: isPrisslag(r.pris) ? r.pris : "butik",
    skapadAv: String(r.skapad_av),
    skapare: String(r.skapare),
    epost: String(r.epost ?? ""),
    kundId: (r.kund_id as string | null) ?? null,
    createdAt: tid(r.created_at),
    updatedAt: tid(r.updated_at),
  };
}

export type Skapare = { userId: string; namn: string; epost: string; kundId?: string | null };

/** Klubbarnas produkter som finns publicerade i bolaget, i den ordning de valts. En klubb utan någon kvar utelämnas. */
async function giltiga(companyId: string, val: Klubbval[]): Promise<Klubbval[]> {
  const ut: Klubbval[] = [];
  for (const k of val.slice(0, MAX_KLUBBAR)) {
    const finns = new Set((await sortiment(companyId, k.id)).map((r) => r.clubProductId));
    const produkter = [...new Set(k.produkter)].filter((p) => finns.has(p)).slice(0, MAX_PRODUKTER);
    if (produkter.length) ut.push({ id: k.id, produkter });
  }
  return ut;
}

/** Ett nytt dokument ur klubbarnas produkter. Den som anropar har kontrollerat att klubbarna är personens. */
export async function skapaDokument(d: { companyId: string; slag: Dokumentslag; titel?: string; klubbar: Klubbval[]; pris: Prisslag; av: Skapare }): Promise<Dokument> {
  const klubbar = await giltiga(d.companyId, d.klubbar);
  if (!klubbar.length) throw new VisaFel("Välj minst en produkt.");
  if (d.slag === "blad" && klubbar.length > 1) throw new VisaFel("Ett säljblad gäller en klubb. Välj katalog för flera.");
  const u = await klubbarnasUnderlag(d.companyId, [{ ...klubbar[0], produkter: klubbar[0].produkter.slice(0, 1) }], "inga", { namn: "", epost: "" });
  const titel = d.titel?.trim().slice(0, 120) || (klubbar.length === 1 ? (u.klubbar[0]?.namn ?? SLAG_NAMN[d.slag]) : saljTexter(u.sprak).kollektioner);
  return spara({ companyId: d.companyId, slag: d.slag, titel, klubbar: klubbar.map((k) => k.id), kalla: { klubbar }, pris: d.pris, av: d.av });
}

/** En presentation eller ett blad ur ett förslag. Priserna är förslagets: visas de inte där visas de inte här. `priser`: den som gör det får se dem. */
export async function dokumentUrForslag(companyId: string, forslagId: string, slag: Dokumentslag, av: Skapare, priser = true): Promise<Dokument> {
  const f = await hamtaForslag(forslagId);
  if (!f || f.companyId !== companyId) throw new VisaFel("Förslaget finns inte.");
  return spara({ companyId, slag, titel: f.rubrik, klubbar: [f.clubId], kalla: { forslag: f.id }, pris: f.visaPriser && priser ? "lista" : "inga", av, forslag: f.id });
}

async function spara(d: { companyId: string; slag: Dokumentslag; titel: string; klubbar: string[]; kalla: Kalla; pris: Prisslag; av: Skapare; forslag?: string }): Promise<Dokument> {
  const [r] = await query(
    "INSERT INTO sales_docs (id, company_id, slag, titel, club_ids, kalla, pris, proposal_id, skapad_av, skapare, epost, kund_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *",
    [newId("sm"), d.companyId, d.slag, d.titel, d.klubbar, JSON.stringify(d.kalla), d.pris, d.forslag ?? null, d.av.userId, d.av.namn.slice(0, 120), d.av.epost.slice(0, 200), d.av.kundId ?? null],
  );
  return till(r);
}

export async function hamtaDokument(id: string, companyId?: string): Promise<Dokument | null> {
  const [r] = await query("SELECT * FROM sales_docs WHERE id = $1 AND ($2::text IS NULL OR company_id = $2)", [id, companyId ?? null]);
  return r ? till(r) : null;
}

/**
 * Får den med `insyn` se dokumentet? Personalen ser bolagets. En säljare ser dem vars alla klubbar är dess egna; en
 * partner dessutom bara sina egna och företagets. Ett dokument ur ett förslag följer förslagets rätt.
 */
export async function farDokument(d: Dokument, insyn: Insyn | undefined): Promise<boolean> {
  if ("forslag" in d.kalla) {
    const f = await hamtaForslag(d.kalla.forslag);
    return Boolean(f && f.companyId === d.companyId && farForslag(f, insyn));
  }
  if (!insyn) return true;
  if (insyn.roll === "klubb" || !d.klubbar.every((k) => insyn.klubbar.includes(k))) return false;
  return insyn.roll === "saljare" || d.skapadAv === insyn.userId || Boolean(d.kundId && d.kundId === insyn.kundId);
}

export type ValbarKlubb = { id: string; namn: string; kollektioner: { id: string; namn: string; antal: number }[] };

/** Klubbarna med publicerade produkter och deras kollektioner, den senaste först. `klubbar`: bara de här (klubbspärren). */
export async function valbaraKlubbar(companyId: string, klubbar?: string[]): Promise<ValbarKlubb[]> {
  const med = await klubbarMedSortiment(companyId, klubbar);
  if (!med.length) return [];
  const rader = await query<{ club_id: string; id: string; name: string; n: string }>(
    `SELECT cp.club_id, d.id, d.name, count(*) AS n FROM club_products cp JOIN designs d ON d.id = cp.design_id
     WHERE d.company_id = $1 AND cp.status = 'publicerad' AND cp.club_id = ANY($2) AND NOT (cp.sku = ANY($3::text[])) GROUP BY cp.club_id, d.id, d.name, d.created_at ORDER BY d.created_at DESC, d.id`,
    [companyId, med.map((k) => k.id), doldaEgna(companyId)],
  );
  const per = new Map<string, ValbarKlubb["kollektioner"]>();
  for (const r of rader) per.set(r.club_id, [...(per.get(r.club_id) ?? []), { id: r.id, namn: r.name, antal: Number(r.n) }]);
  return med.map((k) => ({ id: k.id, namn: k.namn, kollektioner: per.get(k.id) ?? [] }));
}

export type Butik = { id: string; namn: string; klubbar: string[] };
/** Partnerföretagen med minst två av klubbarna `valbara`: en butiks alla klubbar väljs på en gång. En partner ser bara det egna. */
export async function butikerna(companyId: string, valbara: string[], insyn: Insyn | undefined): Promise<Butik[]> {
  const med = new Set(valbara);
  return (await kunder(companyId))
    .filter((k) => k.typ === "partner" && (insyn?.roll !== "partner" || k.id === insyn.kundId))
    .map((k) => ({ id: k.id, namn: k.namn, klubbar: k.klubbar.filter((id) => med.has(id)).slice(0, MAX_KLUBBAR) }))
    .filter((k) => k.klubbar.length > 1);
}

export type Dokumentrad = Dokument & { delningar: number; visningar: number };

/** De senast ändrade dokumenten som den med `insyn` ser, med antalet giltiga länkar och hur många gånger de öppnats. */
export async function listaDokument(companyId: string, insyn: Insyn | undefined, limit = 200): Promise<Dokumentrad[]> {
  const rader = await query(
    `SELECT d.*, (SELECT count(*) FROM sales_links l WHERE l.doc_id = d.id AND l.aterkallad_at IS NULL AND l.utgar > now())::int AS delningar,
      (SELECT coalesce(sum(visningar), 0) FROM sales_links l WHERE l.doc_id = d.id)::int AS visade
     FROM sales_docs d WHERE d.company_id = $1 ORDER BY d.updated_at DESC LIMIT $2`,
    // Klubbspärren prövas efteråt: då läses fler, så att ens egna inte hamnar utanför.
    [companyId, insyn ? limit * 10 : limit],
  );
  const alla = rader.map((r) => ({ ...till(r), delningar: Number(r.delningar), visningar: Number(r.visade) }));
  if (!insyn) return alla;
  const med = await Promise.all(alla.map((d) => farDokument(d, insyn)));
  return alla.filter((_, i) => med[i]).slice(0, limit);
}

/** Ändrar dokumentet: titeln, sidorna, priserna och produkterna. Det som inte är med lämnas orört. */
export async function sparaDokument(d: Dokument, a: { titel?: string; sidor?: unknown; pris?: Prisslag; klubbar?: Klubbval[] }): Promise<Dokument> {
  const klubbar = a.klubbar && "klubbar" in d.kalla ? await giltiga(d.companyId, a.klubbar.filter((k) => d.klubbar.includes(k.id))) : null;
  if (klubbar && !klubbar.length) throw new VisaFel("Välj minst en produkt.");
  const [r] = await query(
    `UPDATE sales_docs SET titel = coalesce($3, titel), sidor = coalesce($4::jsonb, sidor), pris = coalesce($5, pris), kalla = coalesce($6::jsonb, kalla), updated_at = now() WHERE id = $1 AND company_id = $2 RETURNING *`,
    [d.id, d.companyId, a.titel?.trim().slice(0, 120) || null, a.sidor === undefined ? null : JSON.stringify(rensaSidval(a.sidor)), a.pris ?? null, klubbar ? JSON.stringify({ klubbar }) : null],
  );
  if (!r) throw new VisaFel("Dokumentet finns inte längre.");
  return till(r);
}

export async function taBortDokument(id: string, companyId: string): Promise<void> {
  await query("DELETE FROM sales_docs WHERE id = $1 AND company_id = $2", [id, companyId]);
}

export type Innehallet = { underlag: Underlag; /** Alla sidor, också de som inte är med. */ sidor: Dokumentsida[]; ytor: Yta[]; bolag: string };

/** Dokumentets innehåll just nu. `ytor` är sidorna som är med, ritade. */
export async function innehallet(d: Dokument): Promise<Innehallet> {
  const avsandare = { namn: d.skapare, epost: d.epost };
  const f = "forslag" in d.kalla ? await hamtaForslag(d.kalla.forslag) : null;
  const giltigt = f && f.companyId === d.companyId ? f : null;
  const valda = valdaKorningar(d.sidor);
  const [underlag, bolag] = await Promise.all([
    "klubbar" in d.kalla ? klubbarnasUnderlag(d.companyId, d.kalla.klubbar, d.pris, avsandare, valda) : giltigt ? forslagetsUnderlag(giltigt, avsandare, d.pris, valda) : Promise.resolve<Underlag>({ klubbar: [], sprak: "sv", prisslag: "inga", bestallning: { sv: TOM, de: TOM } }),
    query<{ name: string }>("SELECT name FROM companies WHERE id = $1", [d.companyId]).then((r) => r[0]?.name ?? ""),
  ]);
  const sidor = dokumentsidor(sidforslag(underlag, { slag: d.slag, titel: d.titel, datum: new Date(d.createdAt), avsandare: giltigt ? [giltigt.saljare, bolag].filter(Boolean).join(", ") : bolag, ...(giltigt ? { forslag: true, meddelande: giltigt.meddelande } : {}) }), d.sidor);
  return { underlag, sidor, ytor: rita(sidor.filter((s) => s.med), d.slag), bolag };
}
const TOM = { kontakt: { namn: "", epost: "", telefon: "" }, villkor: "", leverans: "" };

/** Uppgifterna som filen görs av (./fil.ts). */
export const filunderlag = (d: Dokument, i: Innehallet) => ({ ytor: i.ytor, companyId: d.companyId, titel: d.titel, av: i.bolag, farger: i.underlag.klubbar.length === 1 ? i.underlag.klubbar[0].farger : [], ...(i.underlag.klubbar[0]?.land ? { land: i.underlag.klubbar[0].land } : {}) });
