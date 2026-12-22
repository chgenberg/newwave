"use server";

import { revalidatePath } from "next/cache";
import { sortiment } from "@/lib/b2b/order";
import { hamtaForslag, farForslag } from "@/lib/forslag/forslag";
import { logga } from "@/lib/handelser/logg";
import { behorigPersonal, far } from "@/lib/konto/atkomst";
import { designensBolag } from "@/lib/koppling/bildatkomst";
import { type Argument, argumentUtkast, isArgumentSlag, kollektionsUtkast, sparaArgument } from "@/lib/salj/argument";
import { minaKlubbar, mittDokument, saljare, SKRIVER, tillatetPris } from "@/lib/salj/atkomst";
import { aterkalla, dela, type Lank } from "@/lib/salj/delning";
import { dokumentUrForslag, MAX_KLUBBAR, skapaDokument, sparaDokument, taBortDokument } from "@/lib/salj/dokument";
import { glomFiler } from "@/lib/salj/fil";
import { isDokumentslag, type Sidval } from "@/lib/salj/sidor";
import { isPrisslag, type Klubbval } from "@/lib/salj/underlag";
import { sparaUppgifter, type Uppgifter } from "@/lib/salj/uppgifter";
import { query } from "@/lib/poc/db";

/** Säljmaterialets knappar (krav 8.1 och 14.3), för portalen och dashboarden. Varje åtgärd prövar personens egen rätt. */
export type Svar<T = object> = ({ ok: true } & T) | { fel: string };

const TILL = "/portal/saljmaterial";
const fel = (e: unknown): { fel: string } => {
  console.error("salj/atgard", e instanceof Error ? e.message : e);
  return { fel: e instanceof Error && e.message.length < 160 ? e.message : "Det gick inte just nu. Försök igen." };
};
const SAKNAS = { fel: "Materialet finns inte, eller hör inte till dina klubbar." };
const rita = () => {
  revalidatePath("/portal/saljmaterial", "layout");
  revalidatePath("/newwave/craft/saljmaterial", "layout");
};

/** Nytt material för klubbarna, med produkterna ur de valda kollektionerna (alla när inga är valda). */
export async function skapa(p: { slag: string; titel: string; klubbar: string[]; kollektioner: string[]; pris: string }): Promise<Svar<{ id: string }>> {
  const s = await saljare(TILL);
  if (!isDokumentslag(p.slag) || !isPrisslag(p.pris) || !Array.isArray(p.klubbar) || !Array.isArray(p.kollektioner)) return { fel: "Okänt val." };
  if (new Set(p.klubbar).size > MAX_KLUBBAR) return { fel: `Högst ${MAX_KLUBBAR} klubbar i ett material.` };
  const klubbar = await minaKlubbar(s, p.klubbar.filter((k) => typeof k === "string"));
  if (!klubbar.length || klubbar.length < new Set(p.klubbar).size) return { fel: "Klubben hör inte till dina klubbar." };
  try {
    const med = new Set(p.kollektioner);
    const val: Klubbval[] = [];
    // I den ordning de valdes.
    for (const id of p.klubbar.filter((k) => klubbar.includes(k))) val.push({ id, produkter: (await sortiment(s.v.companyId, id)).filter((r) => !med.size || med.has(r.designId)).map((r) => r.clubProductId) });
    const d = await skapaDokument({ companyId: s.v.companyId, slag: p.slag, titel: p.titel, klubbar: val, pris: tillatetPris(s, p.pris), av: s.av });
    await logga({ handelse: "saljmaterial_skapat", vem: { id: s.v.userId, namn: s.v.namn }, companyId: s.v.companyId, clubId: d.klubbar.length === 1 ? d.klubbar[0] : null, detalj: { id: d.id, slag: d.slag, titel: d.titel, klubbar: d.klubbar.length } });
    rita();
    return { ok: true, id: d.id };
  } catch (e) {
    return fel(e);
  }
}

/** En presentation eller ett säljblad ur ett förslag. */
export async function skapaUrForslag(forslagId: string, slag: string): Promise<Svar<{ id: string }>> {
  const s = await saljare(TILL);
  const f = typeof forslagId === "string" ? await hamtaForslag(forslagId) : null;
  if (!isDokumentslag(slag) || !f || f.companyId !== s.v.companyId || !farForslag(f, s.insyn)) return { fel: "Förslaget finns inte." };
  try {
    const d = await dokumentUrForslag(s.v.companyId, f.id, slag, s.av, far(s.v, "priser"));
    await logga({ handelse: "saljmaterial_skapat", vem: { id: s.v.userId, namn: s.v.namn }, companyId: s.v.companyId, clubId: f.nyKund ? null : f.clubId, detalj: { id: d.id, slag, titel: d.titel, forslag: f.id } });
    rita();
    return { ok: true, id: d.id };
  } catch (e) {
    return fel(e);
  }
}

/** Sparar titeln, sidorna (ordningen, vilka som är med, rubrikerna och texterna), priserna och produkterna. */
export async function spara(id: string, a: { titel?: string; sidor?: Sidval[]; pris?: string; klubbar?: Klubbval[] }): Promise<Svar> {
  const s = await saljare(TILL);
  const d = await mittDokument(s, id);
  if (!d) return SAKNAS;
  try {
    await sparaDokument(d, { titel: a.titel, sidor: a.sidor, ...(isPrisslag(a.pris) ? { pris: tillatetPris(s, a.pris) } : {}), ...(Array.isArray(a.klubbar) ? { klubbar: a.klubbar.filter((k) => typeof k?.id === "string" && Array.isArray(k.produkter)) } : {}) });
    rita();
    return { ok: true };
  } catch (e) {
    return fel(e);
  }
}

export async function taBort(id: string): Promise<Svar> {
  const s = await saljare(TILL);
  const d = await mittDokument(s, id);
  if (!d) return SAKNAS;
  await taBortDokument(d.id, d.companyId);
  // De färdiga filerna är ett mellanlager: det borttagna ska inte ligga kvar där.
  await glomFiler().catch(() => undefined);
  await logga({ handelse: "saljmaterial_borttaget", vem: { id: s.v.userId, namn: s.v.namn }, companyId: d.companyId, detalj: { id: d.id, slag: d.slag, titel: d.titel } });
  rita();
  return { ok: true };
}

/** En ny länk till materialet, för någon utan konto. */
export async function delaLank(id: string, dagar: number): Promise<Svar<{ lank: Lank }>> {
  const s = await saljare(TILL);
  const d = await mittDokument(s, id);
  if (!d) return SAKNAS;
  const lank = await dela(d, { userId: s.v.userId, namn: s.v.namn }, dagar);
  await logga({ handelse: "saljmaterial_delat", vem: { id: s.v.userId, namn: s.v.namn }, companyId: d.companyId, clubId: d.klubbar.length === 1 ? d.klubbar[0] : null, detalj: { id: d.id, lank: lank.id, titel: d.titel, utgar: lank.utgar } });
  rita();
  return { ok: true, lank };
}

export async function aterkallaLank(id: string, lank: string): Promise<Svar> {
  const s = await saljare(TILL);
  const d = await mittDokument(s, id);
  if (!d) return SAKNAS;
  if (await aterkalla(lank, d.id, d.companyId, s.v.userId)) await logga({ handelse: "saljmaterial_aterkallat", vem: { id: s.v.userId, namn: s.v.namn }, companyId: d.companyId, clubId: d.klubbar.length === 1 ? d.klubbar[0] : null, detalj: { id: d.id, lank, titel: d.titel } });
  rita();
  return { ok: true };
}

// ── Säljargumenten och uppgifterna, för administratören ─────────────────────

const ADMIN = "/newwave/craft/saljmaterial/argument";

/** Är kollektionen eller produkten bolagets? */
async function bolagets(companyId: string, slag: "kollektion" | "produkt", ref: string): Promise<boolean> {
  if (slag === "kollektion") return (await designensBolag(ref)) === companyId;
  return (await query("SELECT 1 FROM club_products c JOIN designs d ON d.id = c.design_id WHERE d.company_id = $1 AND c.sku = $2 LIMIT 1", [companyId, ref])).length > 0;
}

export async function sparaArgumenten(slag: string, ref: string, a: Argument): Promise<Svar<{ argument: Argument }>> {
  const v = await behorigPersonal(SKRIVER, ADMIN);
  if (!isArgumentSlag(slag) || typeof ref !== "string" || !Array.isArray(a?.sv) || !Array.isArray(a?.de) || !(await bolagets(v.companyId, slag, ref))) return { fel: "Produkten finns inte." };
  const argument = await sparaArgument(v.companyId, slag, ref, { sv: a.sv.map(String), de: a.de.map(String) }, v.userId);
  await logga({ handelse: "saljargument_andrat", vem: { id: v.userId, namn: v.namn }, companyId: v.companyId, ...(slag === "kollektion" ? { designId: ref } : {}), detalj: { slag, ref, antal: argument.sv.length } });
  rita();
  return { ok: true, argument };
}

/** Ett utkast ur produktunderlaget. Inget sparas förrän någon har läst och sparat det. */
export async function utkastTillArgument(slag: string, ref: string): Promise<Svar<{ argument: Argument }>> {
  const v = await behorigPersonal(SKRIVER, ADMIN);
  if (!isArgumentSlag(slag) || typeof ref !== "string" || !(await bolagets(v.companyId, slag, ref))) return { fel: "Produkten finns inte." };
  if (slag === "produkt") return { ok: true, argument: { sv: argumentUtkast(ref, "sv"), de: argumentUtkast(ref, "de") } };
  const skus = (await query<{ sku: string }>("SELECT DISTINCT sku FROM club_products WHERE design_id = $1 AND status = 'publicerad'", [ref])).map((r) => r.sku);
  return { ok: true, argument: { sv: kollektionsUtkast(skus, "sv"), de: kollektionsUtkast(skus, "de") } };
}

export async function sparaUppgifterna(u: Uppgifter): Promise<Svar> {
  const v = await behorigPersonal(SKRIVER, ADMIN);
  const t = (x: unknown) => (typeof x === "string" ? x : "");
  try {
    await sparaUppgifter(v.companyId, { kontakt: t(u?.kontakt), epost: t(u?.epost), telefon: t(u?.telefon), leveranstid: t(u?.leveranstid), leveranstidDe: t(u?.leveranstidDe), villkorDe: t(u?.villkorDe) }, v.userId);
    rita();
    return { ok: true };
  } catch (e) {
    return fel(e);
  }
}
